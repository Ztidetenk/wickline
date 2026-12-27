import type { Candle, Timeframe } from "@/lib/types";
import { INDIA_CLOSE, INDIA_OPEN } from "@/lib/symbols";
import { instrumentKey } from "./catalogue";

/**
 * NSE and BSE prices from Upstox's free market data service. Its rules allow private use only, and ask
 * for an Upstox account. A token is optional here because the price history answers without one.
 */
const API = "https://api.upstox.com";
const DAY = 86400;
type Row = [string, number, number, number, number, number, number];

const cache = new Map<string, { at: number; value: Promise<unknown> }>();
/** Shares identical requests, so several panels asking for one price cost one call. */
function once<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as Promise<T>;
  const value = load();
  value.catch(() => { if (cache.get(key)?.value === value) cache.delete(key); });
  cache.delete(key);
  cache.set(key, { at: Date.now(), value });
  while (cache.size > 400) cache.delete(cache.keys().next().value!);
  return value;
}

async function call<T>(path: string): Promise<T> {
  const token = process.env.UPSTOX_ACCESS_TOKEN?.trim();
  const res = await fetch(API + path, {
    headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(12_000), cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.status !== "success") throw new Error(`Upstox HTTP ${res.status} ${body?.errors?.[0]?.errorCode ?? ""}`.trim());
  return body.data as T;
}

const date = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
const istNow = () => Date.now() / 1000 + 19800;

/** Oldest first. Daily and weekly bars are stored at 00:00 UTC of their Indian date, so the date axis reads correctly. */
const bars = (rows: Row[], daily: boolean): Candle[] => rows.map((r) => ({
  time: daily ? Date.parse(`${r[0].slice(0, 10)}T00:00:00Z`) / 1000 : Date.parse(r[0]) / 1000,
  open: r[1], high: r[2], low: r[3], close: r[4], volume: r[5],
})).reverse();

const UNIT: Record<Timeframe, { path: string; span: number; windows: number }> = {
  // Spans stay inside Upstox's limit for one request: a month, a quarter, a decade.
  "15m": { path: "minutes/15", span: 27, windows: 2 },
  "1h": { path: "hours/1", span: 88, windows: 2 },
  "4h": { path: "hours/4", span: 88, windows: 4 },
  "1D": { path: "days/1", span: 3640, windows: 1 },
  "1W": { path: "weeks/1", span: 9000, windows: 1 },
};

async function history(key: string, tf: Timeframe, windows = UNIT[tf].windows, span = UNIT[tf].span) {
  const { path } = UNIT[tf];
  const today = istNow();
  const parts = await Promise.all(Array.from({ length: windows }, (_, i) => {
    const to = date(today - i * (span + 1) * DAY);
    const from = date(today - (i * (span + 1) + span) * DAY);
    const url = `/v3/historical-candle/${encodeURIComponent(key)}/${path}/${to}/${from}`;
    return once(url, 10 * 60_000, () => call<{ candles: Row[] }>(url)).then((d) => d.candles)
      // A company listed last month has no older window. The newest one must load.
      .catch((err) => { if (i) return [] as Row[]; throw err; });
  }));
  return parts.reverse().flatMap((p) => bars(p, tf === "1D" || tf === "1W"));
}

function today(key: string, tf: Exclude<Timeframe, "1W">, ttl: number) {
  const url = `/v3/historical-candle/intraday/${encodeURIComponent(key)}/${UNIT[tf].path}`;
  return once(url, ttl, () => call<{ candles: Row[] }>(url)).then((d) => bars(d.candles, tf === "1D"));
}

interface Holiday { closed_exchanges?: string[]; open_exchanges?: { exchange: string; start_time: number; end_time: number }[] }

/** Whether the exchange is trading right now, counting holidays and special sessions. */
export async function isOpen(exchange: string) {
  const now = istNow();
  const day = date(now);
  const list = await once(`holiday:${day}`, 6 * 3600_000, () => call<Holiday[]>(`/v2/market/holidays/${day}`)).catch(() => [] as Holiday[]);
  const special = list.flatMap((h) => h.open_exchanges ?? []).find((x) => x.exchange === exchange);
  if (special) return Date.now() >= special.start_time && Date.now() < special.end_time;
  if (list.some((h) => h.closed_exchanges?.includes(exchange))) return false;
  const weekday = new Date(now * 1000).getUTCDay();
  const seconds = (now % DAY) - 19800;
  return weekday > 0 && weekday < 6 && seconds >= INDIA_OPEN && seconds < INDIA_CLOSE;
}

/** Later lists win where two describe the same bar. */
function merge(...lists: Candle[][]) {
  const all = new Map<number, Candle>();
  for (const list of lists) for (const c of list) if ([c.open, c.high, c.low, c.close].every((n) => n > 0)) all.set(c.time, c);
  return [...all.values()].sort((a, b) => a.time - b.time);
}

const monday = (t: number) => t - ((new Date(t * 1000).getUTCDay() + 6) % 7) * DAY;

async function series(key: string, tf: Timeframe, ttl: number, short = false): Promise<Candle[]> {
  if (tf !== "1W") {
    const [old, now] = await Promise.all([short ? history(key, tf, 1) : history(key, tf), today(key, tf, ttl)]);
    return merge(old, now);
  }
  // Upstox has no running weekly bar, so build this week's from its days.
  const [weeks, days] = await Promise.all([history(key, "1W"), series(key, "1D", ttl)]);
  const start = monday(Math.floor(istNow() / DAY) * DAY);
  const mine = days.filter((d) => d.time >= start);
  const done = weeks.map((w) => ({ ...w, time: monday(w.time) })).filter((w) => w.time < start);
  if (!mine.length) return done;
  return [...done, {
    time: start, open: mine[0].open, close: mine[mine.length - 1].close, high: Math.max(...mine.map((d) => d.high)),
    low: Math.min(...mine.map((d) => d.low)), volume: mine.reduce((n, d) => n + d.volume, 0),
  }];
}

export async function candles(id: string, tf: Timeframe) {
  const key = await instrumentKey(id);
  if (!key) return null;
  const open = await isOpen(id.slice(0, 3));
  const ttl = open ? 10_000 : 5 * 60_000;
  const [rows, hourly] = await Promise.all([series(key, tf, ttl), series(key, "1h", ttl, tf !== "1h")]);
  return { open, candles: rows.slice(-2500), hourly };
}

/** Last price and the change since the previous session's close. */
export async function quote(id: string) {
  const key = await instrumentKey(id);
  if (!key) return null;
  const open = await isOpen(id.slice(0, 3));
  const [old, now] = await Promise.all([history(key, "1D", 1, 14), today(key, "1D", open ? 55_000 : 10 * 60_000)]);
  const days = merge(old, now);
  const last = days.at(-1);
  if (!last) return null;
  const before = days.at(-2)?.close ?? last.open;
  return { price: last.close, changePct: (last.close / before - 1) * 100 };
}
