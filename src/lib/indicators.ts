import type { Candle, Timeframe } from "./types";
import { marketOf } from "./symbols";

/** Standard indicators, computed from the candles on screen. Every function returns one value per candle, null until there is enough history. */
export const INDICATOR_IDS = ["ema9", "ema21", "ema50", "ema200", "sma20", "sma50", "sma200", "vwap", "bb", "supertrend", "rsi", "macd", "stoch", "atr"] as const;
export type IndicatorId = (typeof INDICATOR_IDS)[number];

export interface Line { name: string; color: string; values: (number | null)[]; dashed?: boolean; bars?: boolean; /** One colour per candle, where the colour carries meaning. */ colors?: string[] }
export interface Indicator { id: IndicatorId; name: string; /** Has its own strip under the chart. */ pane: boolean; /** Fixed scale and guide lines, for readings from 0 to 100. */ guides?: number[]; digits?: number; lines: Line[] }
type Series = (number | null)[];

const UP = "#00D084", DOWN = "#F23645", WHITE = "#E6E8EC", GREY = "#8F96A6", AMBER = "#F5A524", BLUE = "#6EA8FE", CORAL = "#FF8A65", LIME = "#B6E06A";
export const INDICATOR_COLORS: Partial<Record<IndicatorId, string>> = { ema9: AMBER, ema21: WHITE, ema50: BLUE, ema200: CORAL, sma20: WHITE, sma50: BLUE, sma200: CORAL, vwap: LIME };

/** Averages `n` values at a time. A stretch with a gap in it has no average. */
export function sma(v: Series, n: number): Series {
  let sum = 0;
  let have = 0;
  return v.map((x, i) => {
    if (x !== null) { sum += x; have++; }
    const old = i >= n ? v[i - n] : null;
    if (old !== null) { sum -= old; have--; }
    return have === n ? sum / n : null;
  });
}
/** Starts from the plain average of the first `n` values, then gives each new value a weight of `k`. */
function smooth(v: Series, n: number, k: number): Series {
  const first = v.findIndex((x) => x !== null);
  let prev: number | null = null;
  let sum = 0;
  return v.map((x, i) => {
    if (x === null || first < 0) return null;
    const seen = i - first + 1;
    if (seen < n) { sum += x; return null; }
    prev = prev === null ? (sum + x) / n : x * k + prev * (1 - k);
    return prev;
  });
}
export const ema = (v: Series, n: number) => smooth(v, n, 2 / (n + 1));
/** Wilder's smoothing, used by RSI and ATR. */
const wilder = (v: Series, n: number) => smooth(v, n, 1 / n);

export function rsi(close: number[], n = 14): Series {
  const change = close.map((c, i) => (i ? c - close[i - 1] : null));
  const gain = wilder(change.map((d) => (d === null ? null : Math.max(d, 0))), n);
  const loss = wilder(change.map((d) => (d === null ? null : Math.max(-d, 0))), n);
  return gain.map((g, i) => { const l = loss[i]; return g === null || l === null ? null : g + l === 0 ? 50 : (100 * g) / (g + l); });
}
export const atr = (c: Candle[], n = 14) => wilder(c.map((b, i) => (i ? Math.max(b.high, c[i - 1].close) - Math.min(b.low, c[i - 1].close) : b.high - b.low)), n);

export function macd(close: number[]) {
  const slow = ema(close, 26);
  const line = ema(close, 12).map((f, i) => { const s = slow[i]; return f === null || s === null ? null : f - s; });
  const signal = ema(line, 9);
  return { line, signal, histogram: line.map((l, i) => { const s = signal[i]; return l === null || s === null ? null : l - s; }) };
}
export function bollinger(close: number[], n = 20, width = 2) {
  const mid = sma(close, n);
  const band = mid.map((m, i) => (m === null ? null : width * Math.sqrt(close.slice(i - n + 1, i + 1).reduce((s, x) => s + (x - m) ** 2, 0) / n)));
  const at = (sign: number) => mid.map((m, i) => { const b = band[i]; return m === null || b === null ? null : m + sign * b; });
  return { mid, upper: at(1), lower: at(-1) };
}
export function stochastic(c: Candle[], n = 14) {
  const raw = c.map((b, i): number | null => {
    if (i < n - 1) return null;
    let high = -Infinity;
    let low = Infinity;
    for (let j = i - n + 1; j <= i; j++) { high = Math.max(high, c[j].high); low = Math.min(low, c[j].low); }
    return high === low ? 50 : (100 * (b.close - low)) / (high - low);
  });
  const k = sma(raw, 3);
  return { k, d: sma(k, 3) };
}
export function supertrend(c: Candle[], n = 10, factor = 3) {
  const range = atr(c, n);
  let upper = Infinity;
  let lower = -Infinity;
  let up = true;
  return c.map((b, i): { value: number; up: boolean } | null => {
    const r = range[i];
    if (r === null) return null;
    const mid = (b.high + b.low) / 2;
    const before = i ? c[i - 1].close : b.close;
    // Each band only moves towards the price, until the price breaks through it.
    upper = mid + factor * r < upper || before > upper ? mid + factor * r : upper;
    const floor = mid - factor * r;
    lower = floor > lower || before < lower ? floor : lower;
    up = up ? b.close >= lower : b.close > upper;
    return { value: up ? lower : upper, up };
  });
}
/** Indices are calculated, not traded, so their candles carry no volume. */
const untraded = (c: Candle[]) => !c.some((b) => b.volume > 0);
/** What VWAP starts afresh with: each day, or each month on daily bars and each year on weekly ones. */
const since = (tf: Timeframe) => (tf === "1D" ? "month" : tf === "1W" ? "year" : "day");
/**
 * The average price paid since the day began (the UTC day, or the trading day in India), or since the month or year began on long bars.
 * Without volume every bar counts the same, and the name says so.
 */
export function vwap(c: Candle[], symbol: string, tf: Timeframe): Series {
  const shift = marketOf(symbol) === "india" ? 19800 : 0;
  const equal = untraded(c);
  const length = { day: 10, month: 7, year: 4 }[since(tf)];
  const periodOf = (b: Candle) => new Date((b.time + shift) * 1000).toISOString().slice(0, length);
  let period = "";
  let money = 0;
  let volume = 0;
  // The first period on the chart may have started before the first candle, so it is left out, unless it is all there is.
  const only = c.length > 0 && periodOf(c[0]) === periodOf(c[c.length - 1]);
  let whole = only;
  return c.map((b, i) => {
    const p = periodOf(b);
    if (p !== period) { whole = only || i > 0; period = p; money = 0; volume = 0; }
    const weight = equal ? 1 : b.volume;
    money += ((b.high + b.low + b.close) / 3) * weight;
    volume += weight;
    return whole && volume > 0 ? money / volume : null;
  });
}
const vwapName = (c: Candle[], tf: Timeframe) => {
  const notes = [since(tf) === "day" ? "" : `this ${since(tf)}`, untraded(c) ? "no volume, plain average" : ""].filter(Boolean);
  return notes.length ? `VWAP (${notes.join(", ")})` : "VWAP";
};

/** Everything the chart, the legend and Ember need to know about one indicator. */
export function compute(id: IndicatorId, c: Candle[], symbol: string, tf: Timeframe): Indicator {
  const close = c.map((b) => b.close);
  const over = (name: string, lines: Line[]): Indicator => ({ id, name, pane: false, lines });
  const average = /^(ema|sma)(\d+)$/.exec(id);
  if (average) {
    const n = Number(average[2]);
    const name = `${average[1].toUpperCase()} ${n}`;
    return over(name, [{ name, color: INDICATOR_COLORS[id]!, dashed: average[1] === "sma", values: average[1] === "ema" ? ema(close, n) : sma(close, n) }]);
  }
  switch (id) {
    case "vwap": return over(vwapName(c, tf), [{ name: "VWAP", color: LIME, values: vwap(c, symbol, tf) }]);
    case "bb": { const b = bollinger(close); return over("BB 20", [{ name: "BB upper", color: GREY, values: b.upper }, { name: "BB middle", color: GREY, dashed: true, values: b.mid }, { name: "BB lower", color: GREY, values: b.lower }]); }
    case "supertrend": { const s = supertrend(c); return over("Supertrend", [{ name: "Supertrend", color: UP, values: s.map((x) => x?.value ?? null), colors: s.map((x) => (x?.up === false ? DOWN : UP)) }]); }
    case "rsi": return { id, name: "RSI 14", pane: true, guides: [30, 70], digits: 1, lines: [{ name: "RSI", color: WHITE, values: rsi(close) }] };
    case "stoch": { const s = stochastic(c); return { id, name: "Stochastic 14 3 3", pane: true, guides: [20, 80], digits: 1, lines: [{ name: "%K", color: WHITE, values: s.k }, { name: "%D", color: CORAL, values: s.d }] }; }
    case "macd": { const m = macd(close); return { id, name: "MACD 12 26 9", pane: true, lines: [
      { name: "Histogram", color: GREY, bars: true, values: m.histogram, colors: m.histogram.map((h) => `${(h ?? 0) >= 0 ? UP : DOWN}99`) },
      { name: "MACD", color: WHITE, values: m.line }, { name: "Signal", color: CORAL, values: m.signal }] }; }
    default: return { id, name: "ATR 14", pane: true, lines: [{ name: "ATR", color: WHITE, values: atr(c) }] };
  }
}

/** What the menus call each one, in the order they are listed. */
export const INDICATORS: { id: IndicatorId; label: string; hint?: string; pane: boolean }[] = [
  { id: "ema9", label: "EMA 9", pane: false }, { id: "ema21", label: "EMA 21", pane: false }, { id: "ema50", label: "EMA 50", pane: false }, { id: "ema200", label: "EMA 200", pane: false },
  { id: "sma20", label: "SMA 20", pane: false }, { id: "sma50", label: "SMA 50", pane: false }, { id: "sma200", label: "SMA 200", pane: false },
  { id: "vwap", label: "VWAP", pane: false }, { id: "bb", label: "Bollinger Bands", hint: "20, 2", pane: false }, { id: "supertrend", label: "Supertrend", hint: "10, 3", pane: false },
  { id: "rsi", label: "RSI", hint: "14", pane: true }, { id: "macd", label: "MACD", hint: "12, 26, 9", pane: true }, { id: "stoch", label: "Stochastic", hint: "14, 3, 3", pane: true }, { id: "atr", label: "ATR", hint: "14", pane: true },
];

// The chart, the legend and Ember all ask about the same candles, so each answer is worked out once and dropped with them.
const known = new WeakMap<Candle[], Map<IndicatorId, Indicator>>();
export function indicatorsFor(ids: readonly IndicatorId[], c: Candle[], symbol: string, tf: Timeframe): Indicator[] {
  if (!ids.length) return [];
  let mine = known.get(c);
  if (!mine) known.set(c, (mine = new Map()));
  return ids.map((id) => { let one = mine.get(id); if (!one) mine.set(id, (one = compute(id, c, symbol, tf))); return one; });
}
