import { gunzipSync } from "node:zlib";
import { INDIA, US, stock, ticker, type SymbolInfo } from "@/lib/symbols";

/** Every Indian share, ETF and index on Upstox's public lists, and every US stock with a Binance contract. */
interface Entry { info: SymbolInfo; key?: string }
interface Instrument { segment: string; instrument_type?: string; trading_symbol: string; name: string; instrument_key: string }

const FILES = "https://assets.upstox.com/market-quote/instruments/exchange";
/** Shares, ETFs and trusts. The rest of these lists is bonds, options and futures. */
const EQUITY = { NSE: new Set(["EQ", "BE", "BZ", "SM", "ST", "SZ", "IT", "IV", "RR"]), BSE: new Set(["A", "B", "X", "XT", "T", "Z", "ZP", "M", "MT", "MS", "TS", "P", "E", "IF"]) };
const DAY = 86_400_000;

async function list(file: string): Promise<Instrument[]> {
  const res = await fetch(`${FILES}/${file}.json.gz`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!res.ok) throw new Error(`Instrument list ${file}: HTTP ${res.status}`);
  return JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8"));
}

const tidy = (name: string) => (name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s(&.-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : name).replace(/\s+/g, " ").trim();

function cached<T>(ttl: number, load: () => Promise<T>) {
  let at = 0;
  let value: Promise<T> | undefined;
  return () => {
    if (!value || Date.now() - at > ttl) {
      at = Date.now();
      const previous = value;
      // A failed refresh keeps yesterday's list, and is tried again in a minute.
      const next = load().catch((err) => { at = Date.now() - ttl + 60_000; if (previous) return previous; value = undefined; throw err; });
      value = next;
    }
    return value;
  };
}

const india = cached(DAY / 2, async () => {
  const out = new Map<string, Entry>(INDIA.map((info) => [info.id, { info }]));
  const lists = await Promise.all((["NSE", "BSE"] as const).map(async (ex) => ({ ex, rows: await list(ex) })));
  for (const { ex, rows } of lists) {
    const add = (r: Instrument, suffix = "") => {
      const id = `${ex}:${r.trading_symbol}${suffix}`;
      const had = out.get(id);
      if (!had?.key) out.set(id, { info: had?.info ?? stock(id, tidy(r.name)), key: r.instrument_key });
    };
    rows.filter((r) => r.segment === `${ex}_EQ` && EQUITY[ex].has(r.instrument_type ?? "")).forEach((r) => add(r));
    rows.filter((r) => r.segment === `${ex}_INDEX`).forEach((r) => add(r, out.get(`${ex}:${r.trading_symbol}`)?.key ? " INDEX" : ""));
  }
  return out;
});

const us = cached(DAY / 2, async () => {
  const [res, names] = await Promise.all([
    fetch("https://fapi.binance.com/fapi/v1/exchangeInfo", { signal: AbortSignal.timeout(20_000), cache: "no-store" }),
    list("US").catch(() => [] as Instrument[]),
  ]);
  if (!res.ok) throw new Error(`Binance contract list: HTTP ${res.status}`);
  const { symbols } = (await res.json()) as { symbols: { symbol: string; baseAsset: string; quoteAsset: string; status: string; underlyingType: string; filters: { filterType: string; tickSize?: string }[] }[] };
  const byTicker = new Map(names.map((n) => [n.trading_symbol.replace(/\W/g, ""), n.name]));
  const starters = new Map(US.map((s) => [s.id, s]));
  return symbols.filter((s) => s.underlyingType === "EQUITY" && s.quoteAsset === "USDT" && s.status === "TRADING" && s.symbol === `${s.baseAsset}USDT`).map((s) => {
    const id = `US:${s.baseAsset}`;
    const tick = s.filters.find((f) => f.filterType === "PRICE_FILTER")?.tickSize?.replace(/0+$/, "") ?? "0.01";
    return starters.get(id) ?? stock(id, byTicker.get(s.baseAsset) ?? s.baseAsset, Math.max(2, tick.split(".")[1]?.length ?? 0));
  });
});

export async function instrumentKey(id: string) {
  return (await india()).get(id)?.key ?? null;
}

/** `indian` is false for everyone but the owner, whose licence for that market is a personal one. */
export async function search(q: string, indian: boolean, limit = 40): Promise<{ results: SymbolInfo[]; missing: string[] }> {
  const [a, b] = await Promise.allSettled([indian ? india() : new Map<string, Entry>(), us()]);
  // One list being down shouldn't hide the other, but the search has to say so.
  const missing = [a.status === "rejected" && "Indian", b.status === "rejected" && "US"].filter((x): x is string => !!x);
  if (missing.length === (indian ? 2 : 1)) throw ((b.status === "rejected" ? b : a) as PromiseRejectedResult).reason;
  const all = [...(b.status === "fulfilled" ? b.value : []), ...(a.status === "fulfilled" ? [...a.value.values()].filter((e) => e.key).map((e) => e.info) : [])];
  const popular = new Set([...INDIA, ...US].map((s) => s.id));
  const words = q.toLowerCase().split(/[\s:]+/).filter(Boolean);
  const term = words.join(" ");
  const score = (s: SymbolInfo) => {
    const t = ticker(s.id).toLowerCase();
    const n = s.name.toLowerCase();
    if (!words.every((w) => `${s.id} ${n}`.toLowerCase().includes(w))) return -1;
    return (t === term ? 100 : t.startsWith(term) ? 60 : n.startsWith(term) ? 50 : words.every((w) => ` ${n}`.includes(` ${w}`)) ? 30 : 10)
      + (popular.has(s.id) ? 20 : 0) + (s.id.startsWith("BSE:") ? 0 : 5) - Math.min(4, t.length / 5);
  };
  const results = all.map((s) => ({ s, n: score(s) })).filter((x) => x.n >= 0).sort((x, y) => y.n - x.n).slice(0, limit).map((x) => x.s);
  return { results, missing };
}
