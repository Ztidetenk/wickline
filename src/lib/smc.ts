import type { Candle, FvgZone, HigherTimeframe, KeyLevel, SmcResult, StructureBreak, Timeframe } from "./types";
import { barOpen } from "./symbols";

const SWING = 5;
const DAY = 86400;

export function atr(c: Candle[], n = 14) {
  if (c.length < 2) return 0;
  const from = Math.max(1, c.length - n);
  let sum = 0;
  for (let i = from; i < c.length; i++) {
    const p = c[i - 1].close;
    sum += Math.max(c[i].high - c[i].low, Math.abs(c[i].high - p), Math.abs(c[i].low - p));
  }
  return sum / (c.length - from);
}

const nyClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** Hourly bar that opened at the most recent 00:00 New York time. */
function nyMidnightBar(hourly: Candle[], asOf: number) {
  for (let i = hourly.length - 1, seen = 0; i >= 0 && seen < 26; i--) {
    if (hourly[i].time > asOf) continue;
    seen++;
    if (nyClock.format(hourly[i].time * 1000) === "00:00") return hourly[i];
  }
  return null;
}

/** Previous UTC day's range plus the New York midnight open, as known at `asOf`. */
export function keyLevels(hourly: Candle[], asOf: number): KeyLevel[] {
  const today = Math.floor(asOf / DAY) * DAY;
  const prev = hourly.filter((b) => b.time >= today - DAY && b.time < today);
  const out: KeyLevel[] = [];
  if (prev.length >= 20) {
    const hi = prev.reduce((a, b) => (b.high > a.high ? b : a));
    const lo = prev.reduce((a, b) => (b.low < a.low ? b : a));
    out.push({ id: "PDH", kind: "level", label: "PDH", price: hi.high, from: hi.time });
    out.push({ id: "PDL", kind: "level", label: "PDL", price: lo.low, from: lo.time });
  }
  const mid = nyMidnightBar(hourly, asOf);
  if (mid) out.splice(1, 0, { id: "MNO", kind: "level", label: "Midnight Open", price: mid.open, from: mid.time });
  return out;
}

/** The same idea for an exchange with opening hours: the last full session's range, plus the current session's open. */
export function sessionLevels(hourly: Candle[], asOf: number): KeyLevel[] {
  const day = (b: Candle) => Math.floor(b.time / DAY);
  const seen = hourly.filter((b) => b.time <= asOf);
  if (!seen.length) return [];
  const today = day(seen[seen.length - 1]);
  const first = seen.find((b) => day(b) === today)!;
  const out: KeyLevel[] = [{ id: "MNO", kind: "level", label: "Day Open", price: first.open, from: first.time }];
  const before = seen.filter((b) => day(b) < today);
  if (before.length) {
    // The day before today's session, whatever weekends or holidays lie between.
    const prev = before.filter((b) => day(b) === day(before[before.length - 1]));
    const hi = prev.reduce((a, b) => (b.high > a.high ? b : a));
    const lo = prev.reduce((a, b) => (b.low < a.low ? b : a));
    out.unshift({ id: "PDH", kind: "level", label: "PDH", price: hi.high, from: hi.time });
    out.push({ id: "PDL", kind: "level", label: "PDL", price: lo.low, from: lo.time });
  }
  return out;
}

/**
 * Nearest open gap on each side of price. A gap is trimmed as later bars trade into it,
 * and dropped once fully filled.
 */
export function openFvgs(c: Candle[], minSize: number): FvgZone[] {
  if (c.length < 3) return [];
  const price = c[c.length - 1].close;
  // Extremes of all bars after i, filled in from the right.
  let maxHigh = -Infinity;
  let minLow = Infinity;
  let bear: FvgZone | null = null;
  let bull: FvgZone | null = null;
  for (let i = c.length - 1; i >= 2; i--) {
    const a = c[i - 2];
    const b = c[i];
    if (!bear && a.low > b.high) {
      const bottom = Math.max(b.high, maxHigh);
      if (a.low - bottom >= minSize && bottom >= price)
        bear = { id: "FVG-BEAR", kind: "fvg", direction: "bearish", label: "Bearish FVG", from: c[i - 1].time, top: a.low, bottom };
    }
    if (!bull && a.high < b.low) {
      const top = Math.min(b.low, minLow);
      if (top - a.high >= minSize && top <= price)
        bull = { id: "FVG-BULL", kind: "fvg", direction: "bullish", label: "Bullish FVG", from: c[i - 1].time, top, bottom: a.high };
    }
    if (bear && bull) break;
    maxHigh = Math.max(maxHigh, b.high);
    minLow = Math.min(minLow, b.low);
  }
  return [bear, bull].filter((z): z is FvgZone => z !== null);
}

/** Closes beyond confirmed swings. With the trend it is a BOS; against it, an MSS. */
function structureBreaks(c: Candle[]) {
  let trend: SmcResult["trend"] = "ranging";
  let hi: { price: number; time: number; broken: boolean } | null = null;
  let lo: { price: number; time: number; broken: boolean } | null = null;
  const breaks: StructureBreak[] = [];
  for (let i = SWING * 2; i < c.length; i++) {
    const p = i - SWING; // confirmed only now, SWING bars later
    let isHi = true;
    let isLo = true;
    for (let j = p - SWING; j <= i; j++) {
      if (j === p) continue;
      if (c[j].high > c[p].high) isHi = false;
      if (c[j].low < c[p].low) isLo = false;
    }
    if (isHi) hi = { price: c[p].high, time: c[p].time, broken: false };
    if (isLo) lo = { price: c[p].low, time: c[p].time, broken: false };

    const push = (dir: "bullish" | "bearish", s: { price: number; time: number }) => {
      const type = trend !== "ranging" && trend !== dir ? "MSS" : "BOS";
      breaks.push({ id: `${type}-${c[i].time}`, kind: "structure", type, direction: dir, label: type, price: s.price, from: s.time, to: c[i].time });
      trend = dir;
    };
    if (hi && !hi.broken && c[i].close > hi.price) { hi.broken = true; push("bullish", hi); }
    if (lo && !lo.broken && c[i].close < lo.price) { lo.broken = true; push("bearish", lo); }
  }
  return { trend, breaks, hi: hi?.price ?? null, lo: lo?.price ?? null };
}

/**
 * `candles` includes the forming bar; signals use closed bars only. `session` is for exchanges with opening
 * hours, and `done` means the market has closed, so the last bar is finished too.
 */
export function analyse(candles: Candle[], hourly: Candle[], { session = false, done = false } = {}): SmcResult {
  const closed = done ? candles : candles.slice(0, -1);
  const last = candles[candles.length - 1];
  const a = atr(closed);
  // "Now" for this chart: the end of its last bar, capped at the newest hourly bar when that bar is still forming.
  // The shortest recent gap between bars, because nights and weekends make some gaps longer than a bar.
  const recentBars = candles.slice(-8);
  const step = Math.min(...recentBars.slice(1).map((b, i) => b.time - recentBars[i].time), Infinity);
  const now = last && hourly.length && Number.isFinite(step) ? Math.min(last.time + step - 1, hourly[hourly.length - 1].time) : 0;
  const { trend, breaks, hi, lo } = structureBreaks(closed);
  // The latest breaks in sequence, plus the shift that began this trend. Every break after that shift is a
  // BOS in the same direction, so leaving some out never hides a change of trend.
  const recent = breaks.slice(-3);
  const shift = breaks.filter((b) => b.type === "MSS").slice(-1).filter((b) => !recent.includes(b));
  return {
    trend, atr: a,
    levels: now ? (session ? sessionLevels : keyLevels)(hourly, now) : [],
    fvgs: openFvgs(candles, a * 0.15),
    structure: [...shift, ...recent],
    swingHigh: hi, swingLow: lo,
  };
}

const HIGHER: Record<Timeframe, Timeframe | null> = { "15m": "1h", "1h": "1D", "4h": "1D", "1D": "1W", "1W": null };

function group(candles: Candle[], tf: Timeframe): Candle[] {
  const out: Candle[] = [];
  for (const b of candles) {
    const time = barOpen(b.time, tf);
    const cur = out[out.length - 1];
    if (!cur || cur.time !== time) out.push({ ...b, time });
    else { cur.high = Math.max(cur.high, b.high); cur.low = Math.min(cur.low, b.low); cur.close = b.close; cur.volume += b.volume; }
  }
  return out;
}

/** The same structure rules, read on the next timeframe up. Null when there is none, or too little history for it. */
export function higherTimeframe(candles: Candle[], hourly: Candle[], tf: Timeframe, done = false): HigherTimeframe | null {
  const timeframe = HIGHER[tf];
  const last = candles[candles.length - 1];
  if (!timeframe || !last) return null;
  const bars = timeframe === "1h" ? hourly.filter((b) => b.time <= last.time) : group(candles, timeframe);
  if (bars.length < SWING * 4) return null;
  const { trend, structure } = analyse(bars, [], { done });
  return {
    timeframe, trend,
    // Only breaks that fall inside the bars on this chart can be drawn on it.
    structure: structure.slice(-2).filter((b) => b.to >= candles[0].time).map((b) => ({ ...b, id: `HTF-${b.id}`, label: `${timeframe} ${b.type}` })),
  };
}
