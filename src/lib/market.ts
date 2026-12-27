import { signedFetch } from "./account";
import type { Candle, Timeframe } from "./types";
import { isCandle } from "./validate";
import { SYMBOLS, TF_BINANCE, TF_SECONDS, barOpen, marketOf, symbolInfo, ticker, type SymbolInfo } from "./symbols";

const REST = ["https://api.binance.com", "https://data-api.binance.vision"];
const WS = "wss://stream.binance.com:9443/ws";
/** US stocks are Binance contracts that follow the share price, on its futures service. */
const US_REST = ["https://fapi.binance.com"];
const US_WS = "wss://fstream.binance.com/market/ws";
const pair = (symbol: string) => (marketOf(symbol) === "us" ? `${ticker(symbol)}USDT` : symbol);

async function getJson(hosts: string[], path: string, signal?: AbortSignal): Promise<unknown> {
  let last: unknown;
  for (const host of hosts) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    const onAbort = () => ctl.abort();
    signal?.addEventListener("abort", onAbort);
    try {
      const res = await fetch(host + path, { signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      last = err;
      if (signal?.aborted) throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  throw last;
}

export async function fetchCandles(symbol: string, tf: Timeframe, signal?: AbortSignal): Promise<Candle[]> {
  const us = marketOf(symbol) === "us";
  const rows = (await getJson(us ? US_REST : REST, `${us ? "/fapi/v1" : "/api/v3"}/klines?symbol=${encodeURIComponent(pair(symbol))}&interval=${TF_BINANCE[tf]}&limit=1000`, signal)) as (string | number)[][];
  return rows.map((r) => ({
    time: Number(r[0]) / 1000, open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5],
  })).filter(isCandle);
}

export interface Ticker { price: number; changePct: number }
const isTicker = (t: Ticker) => t.price > 0 && Number.isFinite(t.price) && Number.isFinite(t.changePct);

export async function fetchTickers(signal?: AbortSignal): Promise<Record<string, Ticker>> {
  const list = encodeURIComponent(JSON.stringify(SYMBOLS.map((s) => s.id)));
  const rows = (await getJson(REST, `/api/v3/ticker/24hr?type=MINI&symbols=${list}`, signal)) as
    { symbol: string; lastPrice: string; openPrice: string }[];
  return Object.fromEntries(rows.map((r) => [r.symbol, {
    price: +r.lastPrice, changePct: (+r.lastPrice / +r.openPrice - 1) * 100,
  }] as const).filter(([, t]) => isTicker(t)));
}

/** One request per symbol: asking for all of them at once returns every contract Binance has. */
export async function fetchUsTickers(ids: string[], signal?: AbortSignal): Promise<Record<string, Ticker>> {
  const rows = await Promise.allSettled(ids.map((id) => getJson(US_REST, `/fapi/v1/ticker/24hr?symbol=${encodeURIComponent(pair(id))}`, signal)));
  return Object.fromEntries(rows.flatMap((r, i) => {
    if (r.status === "rejected") return [];
    const t = r.value as { lastPrice: string; priceChangePercent: string };
    const row = { price: +t.lastPrice, changePct: +t.priceChangePercent };
    return isTicker(row) ? [[ids[i], row]] : [];
  }));
}

/* ---------- Indian stocks, through this app's own server ---------- */

async function getLocal<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await signedFetch(`/api/stocks/${path}`, { signal });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export interface IndiaBars { open: boolean; candles: Candle[]; hourly: Candle[] }
export const fetchIndia = (symbol: string, tf: Timeframe, since: number, signal?: AbortSignal) =>
  getLocal<IndiaBars>(`candles?symbol=${encodeURIComponent(symbol)}&tf=${tf}&since=${since}`, signal);
export const fetchIndiaTickers = (ids: string[], signal?: AbortSignal) =>
  getLocal<Record<string, Ticker>>(`quotes?symbols=${encodeURIComponent(ids.join(","))}`, signal);
export const searchStocks = (q: string, signal?: AbortSignal) =>
  getLocal<{ results: SymbolInfo[]; missing: string[] }>(`search?q=${encodeURIComponent(q)}`, signal);

/** Rupees per US dollar: the European Central Bank's daily rate, from Frankfurter's free service. */
export async function fetchRupeeRate(signal?: AbortSignal): Promise<number> {
  const res = await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR", { signal });
  const rate = res.ok ? Number((await res.json())?.rates?.INR) : NaN;
  if (!(rate > 0)) throw new Error("No exchange rate.");
  return rate;
}

/** Streams the forming candle. Calls onDrop once if the socket closes for any reason but our own. */
export function streamCandles(symbol: string, tf: Timeframe, onCandle: (c: Candle) => void, onDrop: () => void) {
  const ws = new WebSocket(`${marketOf(symbol) === "us" ? US_WS : WS}/${pair(symbol).toLowerCase()}@kline_${TF_BINANCE[tf]}`);
  let closed = false;
  ws.onmessage = (e) => {
    const k = JSON.parse(e.data as string).k;
    if (!k) return;
    const c = { time: k.t / 1000, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v };
    if (isCandle(c)) onCandle(c);
  };
  ws.onclose = () => { if (!closed) { closed = true; onDrop(); } };
  return () => { closed = true; ws.close(); };
}

export interface Book { bid: number; ask: number }
/** The best bid and ask, passed on at most four times a second because the stream can send hundreds. */
export function streamBook(symbol: string, onBook: (b: Book) => void) {
  const url = marketOf(symbol) === "us" ? "wss://fstream.binance.com/public/ws" : WS;
  let ws: WebSocket;
  let latest: Book | null = null;
  let closed = false;
  let drops = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    ws = new WebSocket(`${url}/${pair(symbol).toLowerCase()}@bookTicker`);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string);
      const b = { bid: +m.b, ask: +m.a };
      if (b.bid > 0 && b.ask >= b.bid && Number.isFinite(b.ask)) latest = b;
    };
    ws.onclose = () => { if (!closed) retry = setTimeout(open, Math.min(60_000, 2000 * 2 ** drops++)); };
  };
  open();
  const timer = setInterval(() => { if (latest) { onBook(latest); latest = null; } }, 250);
  return () => { closed = true; clearInterval(timer); clearTimeout(retry); ws.close(); };
}

/** Milliseconds for one round trip to whichever service this chart's prices come from. */
export async function measureLatency(symbol: string, signal?: AbortSignal): Promise<number> {
  const m = marketOf(symbol);
  const url = m === "india" ? "/api/stocks/quotes" : m === "us" ? `${US_REST[0]}/fapi/v1/ping` : `${REST[0]}/api/v3/ping`;
  const start = performance.now();
  const res = await fetch(url, { signal, cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Math.round(performance.now() - start);
}

/* ---------- Simulated feed ---------- */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE_BARS = 180_000; // about five years of 15m bars
const baseCache = new Map<string, Candle[]>();

/** One 15m random walk per symbol. Every other timeframe is aggregated from it, so they all agree. */
function baseSeries(symbol: string): Candle[] {
  const end = barOpen(Date.now() / 1000, "15m");
  const hit = baseCache.get(symbol);
  if (hit && hit[hit.length - 1].time === end) return hit;

  const anchor = symbolInfo(symbol).anchor ?? 100;
  const rand = rng([...symbol].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261));
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
  const out = new Array<Candle>(BASE_BARS);
  let close = anchor;
  let vol = 1;
  // Walk backwards so the series always ends on the anchor price.
  for (let i = BASE_BARS - 1; i >= 0; i--) {
    const age = BASE_BARS - 1 - i;
    vol = Math.max(0.45, Math.min(3, vol * 0.94 + 0.06 + 0.12 * gauss()));
    const pull = Math.log(close / anchor) * 0.00002;
    const drift = 0.00045 * Math.sin(age / 37) + 0.0002 * Math.sin(age / 410);
    const body = 0.0016 * vol * gauss() + drift + pull;
    const open = close / Math.exp(body);
    const wick = close * 0.0009 * vol;
    out[i] = {
      time: end - age * 900, open, close,
      high: Math.max(open, close) + Math.abs(gauss()) * wick,
      low: Math.min(open, close) - Math.abs(gauss()) * wick,
      volume: (6e6 / anchor) * (0.5 + rand() + 260 * Math.abs(body) * vol),
    };
    close = open;
  }
  baseCache.set(symbol, out);
  return out;
}

export function simulatedCandles(symbol: string, tf: Timeframe): Candle[] {
  const base = baseSeries(symbol);
  if (tf === "15m") return base.slice(-1000);
  const need = Math.min(base.length, 1000 * (TF_SECONDS[tf] / 900));
  const out: Candle[] = [];
  for (let i = base.length - need; i < base.length; i++) {
    const b = base[i];
    const t = barOpen(b.time, tf);
    const cur = out[out.length - 1];
    if (!cur || cur.time !== t) out.push({ ...b, time: t });
    else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  return out;
}

export function simulatedStream(symbol: string, tf: Timeframe, last: Candle, onCandle: (c: Candle) => void) {
  let cur = { ...last };
  const timer = setInterval(() => {
    const t = barOpen(Date.now() / 1000, tf);
    if (t > cur.time) cur = { time: t, open: cur.close, high: cur.close, low: cur.close, close: cur.close, volume: 0 };
    const close = cur.close * (1 + (Math.random() - 0.5) * 0.0005);
    cur = {
      ...cur, close, high: Math.max(cur.high, close), low: Math.min(cur.low, close),
      volume: cur.volume + (Math.random() * 40_000) / close,
    };
    onCandle(cur);
  }, 900);
  return () => clearInterval(timer);
}
