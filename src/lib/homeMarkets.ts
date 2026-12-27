import { formatPrice } from "./format";
import { fetchCandles, fetchIndia } from "./market";
import { marketOf, symbolInfo, ticker } from "./symbols";
import type { Candle, Timeframe } from "./types";

/** The bars behind every chart on the home page. Each market is asked for once per visit and time span. */
const cache = new Map<string, Promise<Candle[]>>();
export function barsOf(id: string, tf: Timeframe = "1h"): Promise<Candle[]> {
  const key = `${id} ${tf}`;
  let bars = cache.get(key);
  if (!bars) {
    bars = (marketOf(id) === "india" ? fetchIndia(id, tf, 0).then((d) => d.candles) : fetchCandles(id, tf)).then((c) => {
      if (c.length < 12) throw new Error(`No bars for ${id}`);
      return c.slice(-120);
    });
    cache.set(key, bars);
    bars.catch(() => cache.delete(key));
  }
  return bars;
}

export const UP = "#00d084";
export const DOWN = "#f23645";
export const changeOf = (bars: Candle[]) => (bars[bars.length - 1].close / bars[0].open - 1) * 100;
export const formatChange = (pct: number) => `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%`;

type Look = "candles" | "area" | "bars" | "line";
interface View { tf: Timeframe; look: Look; count: number }
/** Markets of one kind move together, so the same view of each looks like one chart copied. Each gets its own time span and chart type instead. */
const VIEWS: View[] = [
  { tf: "1h", look: "candles", count: 54 },
  { tf: "1W", look: "area", count: 110 },
  { tf: "15m", look: "bars", count: 60 },
  { tf: "1D", look: "candles", count: 70 },
  { tf: "4h", look: "line", count: 90 },
  { tf: "1W", look: "candles", count: 46 },
  { tf: "15m", look: "area", count: 96 },
  { tf: "1D", look: "bars", count: 40 },
  { tf: "1h", look: "line", count: 110 },
  { tf: "4h", look: "candles", count: 36 },
];
const EACH: Record<Timeframe, string> = { "15m": "15-minute", "1h": "hourly", "4h": "4-hour", "1D": "daily", "1W": "weekly" };
/** Counts what is drawn: some stocks have less history than their view asks for. */
export const spanOf = (v: View, drawn: number) => `${drawn} ${EACH[v.tf]} bars`;
export const viewOf = (i: number) => VIEWS[i % VIEWS.length];

/** Draws one market as a picture for the 3D ring: its name, its price and its last bars. */
export function chartPicture(id: string, all: Candle[], { look, tf }: View, w = 720, h = 500): string {
  const bars = all;
  const info = symbolInfo(id);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#13161c";
  g.fillRect(0, 0, w, h);

  const pad = 34;
  g.textBaseline = "alphabetic";
  g.fillStyle = "#e6e8ec";
  g.font = '600 38px "Inter Variable", sans-serif';
  g.fillText(ticker(id).replace(/USDT$/, ""), pad, 66);
  g.fillStyle = "#8f96a6";
  g.font = '400 23px "Inter Variable", sans-serif';
  g.fillText(`${info.name}  ${tf}`, pad, 100, w * 0.55);
  g.textAlign = "right";
  const pct = changeOf(bars);
  g.fillStyle = "#e6e8ec";
  g.font = '500 32px "JetBrains Mono Variable", monospace';
  g.fillText(formatPrice(bars[bars.length - 1].close, id), w - pad, 64);
  g.fillStyle = pct >= 0 ? UP : DOWN;
  g.font = '500 23px "JetBrains Mono Variable", monospace';
  g.fillText(formatChange(pct), w - pad, 100);

  const top = 138, bottom = h - 34;
  const lo = Math.min(...bars.map((b) => b.low)), hi = Math.max(...bars.map((b) => b.high));
  const y = (v: number) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top);
  g.strokeStyle = "rgb(255 255 255 / 0.05)";
  g.lineWidth = 1;
  for (let i = 0; i <= 3; i++) { const gy = Math.round(top + ((bottom - top) * i) / 3) + 0.5; g.beginPath(); g.moveTo(pad, gy); g.lineTo(w - pad, gy); g.stroke(); }
  const step = (w - pad * 2) / bars.length;
  const at = (i: number) => pad + step * (i + 0.5);
  if (look === "area" || look === "line") {
    const color = pct >= 0 ? UP : DOWN;
    g.beginPath();
    bars.forEach((b, i) => (i ? g.lineTo(at(i), y(b.close)) : g.moveTo(at(i), y(b.close))));
    g.lineJoin = "round";
    g.lineWidth = look === "line" ? 5 : 3.5;
    g.strokeStyle = look === "line" ? "#e6e8ec" : color;
    g.stroke();
    if (look === "area") {
      g.lineTo(at(bars.length - 1), h); g.lineTo(at(0), h); g.closePath();
      const fill = g.createLinearGradient(0, top, 0, h);
      fill.addColorStop(0, `${color}66`); fill.addColorStop(1, `${color}00`);
      g.fillStyle = fill; g.fill();
    } else {
      g.fillStyle = color; g.beginPath(); g.arc(at(bars.length - 1), y(bars[bars.length - 1].close), 10, 0, Math.PI * 2); g.fill();
    }
    return canvas.toDataURL("image/webp", 0.92);
  }
  bars.forEach((b, i) => {
    const x = at(i);
    if (look === "bars") {
      g.fillStyle = b.close >= b.open ? UP : DOWN;
      g.fillRect(x - 1.5, y(b.high), 3, Math.max(2, y(b.low) - y(b.high)));
      g.fillRect(x - step * 0.4, y(b.open) - 1.5, step * 0.4, 3);
      g.fillRect(x, y(b.close) - 1.5, step * 0.4, 3);
      return;
    }
    g.fillStyle = b.close >= b.open ? UP : DOWN;
    g.fillRect(x - 1, y(b.high), 2, Math.max(1, y(b.low) - y(b.high)));
    g.fillRect(x - step * 0.34, y(Math.max(b.open, b.close)), step * 0.68, Math.max(2, Math.abs(y(b.open) - y(b.close))));
  });
  return canvas.toDataURL("image/webp", 0.92);
}
