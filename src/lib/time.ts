import type { Timeframe } from "./types";
import { marketOf } from "./symbols";

/** Indian charts read in Indian time. Everything else, which trades around the clock, stays in UTC. */
export const zoneOf = (symbol: string) => (marketOf(symbol) === "india" ? { id: "Asia/Kolkata", label: "IST" } : { id: "UTC", label: "UTC" });

const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(zone: string, style: "stamp" | "date" | "time" | "clock") {
  const key = `${zone}|${style}`;
  let f = cache.get(key);
  if (!f) {
    const time = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, ...(style === "stamp" ? { day: "2-digit", month: "short", ...time } : style === "date" ? { day: "2-digit", month: "short", year: "numeric" }
        : style === "time" ? time : { ...time, second: "2-digit" }),
    });
    cache.set(key, f);
  }
  return f;
}
const daily = (tf: Timeframe) => tf === "1D" || tf === "1W";

/** A bar's label. Daily and weekly bars are stored at 00:00 UTC of their date, so only the date means anything. */
export const barLabel = (time: number, symbol: string, tf: Timeframe) =>
  daily(tf) ? fmt("UTC", "date").format(time * 1000) : fmt(zoneOf(symbol).id, "stamp").format(time * 1000);
export const barTime = (time: number, symbol: string) => fmt(zoneOf(symbol).id, "time").format(time * 1000);
/** The clock in the bottom bar is always Indian time. */
export const clock = (date: Date) => `${fmt("Asia/Kolkata", "clock").format(date)} IST`;

/** "2026-12-24 15:15" in the symbol's own zone, for the text Ember reads. */
export function isoBar(time: number, symbol: string, tf: Timeframe) {
  const shift = !daily(tf) && marketOf(symbol) === "india" ? 19800 : 0;
  const iso = new Date((time + shift) * 1000).toISOString();
  return daily(tf) ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
}

export interface AxisMark { index: number; text: string; strong: boolean }

/**
 * Which bars get a label along the bottom, at least `every` bars apart. A new year beats a new month, which beats a new day, and so
 * on down to the half hour, so the labels always land on moments that mean something.
 */
export function axisMarks(bars: { time: number }[], symbol: string, tf: Timeframe, every: number): AxisMark[] {
  const shift = !daily(tf) && marketOf(symbol) === "india" ? 19800 : 0;
  const dates = bars.map((b) => new Date((b.time + shift) * 1000));
  const rank = (i: number) => {
    const a = dates[i];
    const b = dates[i - 1];
    if (!b) return 0;
    if (a.getUTCFullYear() !== b.getUTCFullYear()) return 7;
    if (a.getUTCMonth() !== b.getUTCMonth()) return 6;
    if (a.getUTCDate() !== b.getUTCDate()) return 5;
    const minutes = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();
    const steps = [720, 360, 180, 60];
    const n = steps.findIndex((s) => Math.floor(minutes(a) / s) !== Math.floor(minutes(b) / s));
    return n < 0 ? 0 : 4 - n;
  };
  const ranks = bars.map((_, i) => rank(i));
  const placed = new Set<number>();
  for (let r = 7; r >= 0; r--) {
    // The nearest label already placed after each bar. The one before it is tracked along the way.
    const next = new Array<number>(bars.length);
    for (let i = bars.length - 1, n = Infinity; i >= 0; i--) { if (placed.has(i)) n = i; next[i] = n; }
    for (let i = 0, before = -Infinity; i < bars.length; i++) {
      if (ranks[i] === r && !placed.has(i) && i - before >= every && next[i] - i >= every) placed.add(i);
      if (placed.has(i)) before = i;
    }
  }
  const month = (d: Date) => d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" });
  return [...placed].map((index) => {
    const d = dates[index];
    const r = ranks[index];
    return {
      index, strong: r >= 6 || (r === 5 && !daily(tf)),
      text: r === 7 ? String(d.getUTCFullYear()) : r === 6 && d.getUTCDate() <= 7 ? month(d) : r >= 5 || daily(tf) ? `${d.getUTCDate()} ${month(d)}` : barTime(bars[index].time, symbol),
    };
  });
}
