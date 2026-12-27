import { isStill } from "./motion";
import type {
  AutoscaleInfo, IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive,
  Logical, PrimitivePaneViewZOrder, SeriesAttachedParameter, Time,
} from "lightweight-charts";
import type { Candle, Drawing, HigherTimeframe, KeyLevel, OverlayGroup, Point, SmcResult, StructureBreak, Timeframe } from "./types";
import { formatNumber } from "./format";
import { axisMarks, barLabel, type AxisMark } from "./time";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export const PALETTE = {
  bg: "#07080A", panel: "#13161C", line: "#1A1D23", grid: "#101216", text: "#E6E8EC", muted: "#8F96A6",
  bull: "#00D084", bear: "#F23645", ember: "#F5A524", draw: "#E6E8EC",
};
const FONT = "'Inter Variable', Inter, sans-serif";
const MONO = "'JetBrains Mono Variable', 'JetBrains Mono', monospace";
const FIBS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export interface OverlayState {
  candles: Candle[];
  step: number;
  symbol: string;
  timeframe: Timeframe;
  volume: boolean;
  precision: number;
  smc: SmcResult;
  htf: HigherTimeframe | null;
  on: boolean;
  groups: Record<OverlayGroup, boolean>;
  /** 0 to 1, for all of Ember's drawings. */
  opacity: number;
  highlight: string | null;
  drawings: Drawing[];
  draft: Drawing | null;
  zoomBox: { a: Point; b: Point } | null;
  countdown: string;
  /** Pull PDH and PDL into the auto-scaled range. Only useful on intraday charts. */
  scaleToLevels: boolean;
}

const GROUPS: OverlayGroup[] = ["levels", "open", "fvg", "structure", "htf"];
const FADE_MS = 180;
const groupOf = (l: KeyLevel): OverlayGroup => (l.id === "MNO" ? "open" : "levels");

const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, "0");

/** Draws Ember's levels, the trader's own drawings, and the price badge in the chart's own canvas, so they pan and zoom with it. */
export class OverlayPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<"Candlestick"> | null = null;
  private requestUpdate: () => void = () => {};
  private revealStart = -Infinity;
  private raf = 0;
  /** How visible each layer is right now, on its way to 0 or 1. */
  private fade: Record<OverlayGroup, number>;
  private fadeRaf = 0;
  /** The round prices the chart picked for its scale. They are drawn here, so they can grow near the pointer. */
  ticks: number[] = [];
  /** Tells the live price tag where the last price sits, or null when it is off the scale. */
  onPrice: (y: number | null, width: number) => void = () => {};
  /** Set while a picture is taken, because the live tag is not part of the canvas. */
  picture = false;
  private crosshairY: number | null = null;
  private crosshairX: number | null = null;
  private marks: { key: string; list: AxisMark[] } = { key: "", list: [] };
  private pointer = { x: 0, toX: 0, y: 0, to: 0, near: 0, on: false, raf: 0 };
  state: OverlayState;

  constructor(initial: OverlayState) {
    this.state = initial;
    this.fade = { levels: 0, open: 0, fvg: 0, structure: 0, htf: 0 };
    for (const g of GROUPS) this.fade[g] = this.target(g);
  }
  private target(g: OverlayGroup) { return this.state.on && this.state.groups[g] ? 1 : 0; }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as unknown as IChartApi;
    this.series = p.series as ISeriesApi<"Candlestick">;
    this.requestUpdate = p.requestUpdate;
  }
  detached() { cancelAnimationFrame(this.pointer.raf); cancelAnimationFrame(this.raf); cancelAnimationFrame(this.fadeRaf); this.chart = null; this.series = null; }

  update(patch: Partial<OverlayState>) {
    Object.assign(this.state, patch);
    if (!this.fadeRaf && GROUPS.some((g) => this.fade[g] !== this.target(g))) this.runFade();
    this.requestUpdate();
  }

  /** Where the crosshair's price and date labels go. */
  crosshair(at: { x: number; y: number | null } | null) { this.crosshairX = at?.x ?? null; this.crosshairY = at?.y ?? null; }
  /** Follows the pointer: the prices, dates and volume near it stand out, then settle when it leaves. */
  point(at: { x: number; y: number } | null) {
    const p = this.pointer;
    p.on = at !== null;
    if (at) { p.to = at.y; p.toX = at.x; if (p.near < 0.01 || isStill()) { p.y = at.y; p.x = at.x; } }
    if (p.raf) return;
    const tick = () => {
      const goal = p.on ? 1 : 0;
      const ease = isStill() ? 1 : 0.24;
      p.y += (p.to - p.y) * ease;
      p.x += (p.toX - p.x) * ease;
      p.near += (goal - p.near) * ease;
      const done = Math.abs(p.to - p.y) < 0.2 && Math.abs(p.toX - p.x) < 0.2 && Math.abs(goal - p.near) < 0.01;
      if (done) { p.y = p.to; p.x = p.toX; p.near = goal; }
      this.requestUpdate();
      p.raf = done ? 0 : requestAnimationFrame(tick);
    };
    p.raf = requestAnimationFrame(tick);
  }

  private runFade() {
    const still = isStill();
    let last = performance.now();
    const tick = (now: number) => {
      const step = still ? 1 : Math.max(0, now - last) / FADE_MS;
      last = now;
      let moving = false;
      for (const g of GROUPS) {
        const to = this.target(g);
        const v = this.fade[g];
        this.fade[g] = to > v ? Math.min(to, v + step) : Math.max(to, v - step);
        if (this.fade[g] !== to) moving = true;
      }
      this.requestUpdate();
      this.fadeRaf = moving ? requestAnimationFrame(tick) : 0;
    };
    this.fadeRaf = requestAnimationFrame(tick);
  }
  /** Draws one layer at its current visibility. */
  private layer(ctx: CanvasRenderingContext2D, g: OverlayGroup, draw: () => void) {
    const a = this.fade[g] * this.state.opacity;
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    draw();
    ctx.restore();
  }

  /** Draws Ember's levels in from the left, one after another. */
  reveal() {
    if (isStill()) return;
    this.revealStart = performance.now();
    cancelAnimationFrame(this.raf);
    const tick = () => {
      this.requestUpdate();
      if (performance.now() - this.revealStart < 1600) this.raf = requestAnimationFrame(tick);
    };
    tick();
  }
  private progress(order: number) {
    const t = (performance.now() - this.revealStart - order * 110) / 650;
    if (t >= 1) return 1;
    return t <= 0 ? 0 : 1 - (1 - t) ** 3;
  }

  /* ---------- coordinates ---------- */

  /** Fractional bar index for any time, including times beyond the last bar or between bars. */
  timeToLogical(time: number) {
    const c = this.state.candles;
    if (!c.length) return 0;
    const last = c.length - 1;
    if (time >= c[last].time) return last + (time - c[last].time) / this.state.step;
    if (time <= c[0].time) return (time - c[0].time) / this.state.step;
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m].time <= time) lo = m; else hi = m; }
    return lo + (time - c[lo].time) / (c[hi].time - c[lo].time);
  }
  logicalToTime(l: number) {
    const c = this.state.candles;
    const last = c.length - 1;
    if (l >= last) return c[last].time + (l - last) * this.state.step;
    if (l <= 0) return c[0].time + l * this.state.step;
    const i = Math.floor(l);
    return c[i].time + (l - i) * (c[i + 1].time - c[i].time);
  }
  private x(time: number) {
    const ts = this.chart!.timeScale();
    const x0 = ts.logicalToCoordinate(0 as Logical) ?? 0;
    return x0 + this.timeToLogical(time) * ts.options().barSpacing;
  }
  xToLogical(x: number) {
    const ts = this.chart!.timeScale();
    return (x - (ts.logicalToCoordinate(0 as Logical) ?? 0)) / ts.options().barSpacing;
  }
  private y(price: number) { return this.series!.priceToCoordinate(price) as number | null; }

  /* ---------- lightweight-charts hooks ---------- */

  autoscaleInfo(_from: Logical, to: Logical): AutoscaleInfo | null {
    const { smc, on, groups, candles, scaleToLevels } = this.state;
    // Only while the latest bar is in view, so scrolling back through history is not squashed.
    const p = smc.levels.filter((l) => groups[groupOf(l)]).map((l) => l.price);
    if (!on || !scaleToLevels || to < candles.length - 1 || !p.length) return null;
    return { priceRange: { minValue: Math.min(...p), maxValue: Math.max(...p) } };
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.view("bottom", (t) => { this.drawGrid(t); this.drawVolume(t); this.drawZones(t); }), this.view("top", (t) => this.drawLines(t))];
  }
  priceAxisPaneViews(): readonly IPrimitivePaneView[] {
    return [this.view("bottom", (t) => this.drawScale(t)), this.view("top", (t) => this.drawAxis(t))];
  }
  timeAxisPaneViews(): readonly IPrimitivePaneView[] {
    return [this.view("top", (t) => this.drawDates(t))];
  }
  private view(z: PrimitivePaneViewZOrder, draw: (t: Target) => void): IPrimitivePaneView {
    return { zOrder: () => z, renderer: () => ({ draw: (t) => { if (this.chart && this.series && this.state.candles.length) draw(t); } }) };
  }

  /* ---------- Ember ---------- */

  private drawZones(target: Target) {
    const { smc, highlight } = this.state;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width } }) => this.layer(ctx, "fvg", () => {
      smc.fvgs.forEach((z, i) => {
        const p = this.progress(i);
        const top = this.y(z.top);
        const bottom = this.y(z.bottom);
        if (top === null || bottom === null || !p) return;
        const x = Math.max(-2, this.x(z.from));
        const color = z.direction === "bearish" ? PALETTE.bear : PALETTE.bull;
        const hot = highlight === z.id;
        const w = (width - x) * p;
        const h = Math.max(2, bottom - top);
        ctx.fillStyle = alpha(color, hot ? 0.3 : 0.14);
        ctx.fillRect(x, top, w, h);
        ctx.strokeStyle = alpha(color, hot ? 0.9 : 0.35);
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, Math.round(top) + 0.5, w, h);
        if (p > 0.6) this.label(ctx, z.label, width - 8, h > 16 ? top + h / 2 : top - 8, color, "right");
      });
    }));
  }

  private drawLines(target: Target) {
    const s = this.state;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const breaks = (list: StructureBreak[], first: number, weight: number) => list.forEach((b, i) => {
        const p = this.progress(i + first);
        const y = this.y(b.price);
        if (y === null || !p) return;
        const x1 = this.x(b.from);
        const x2 = x1 + (this.x(b.to) - x1) * p;
        const color = b.direction === "bullish" ? PALETTE.bull : PALETTE.bear;
        const hot = s.highlight === b.id;
        this.stroke(ctx, x1, y, x2, y, color, hot ? 2.5 : weight, b.type === "BOS" ? [5, 4] : []);
        if (p > 0.6) this.label(ctx, b.label, (Math.max(0, x1) + this.x(b.to)) / 2, y + (b.direction === "bullish" ? -9 : 10), color, "center");
      });
      this.layer(ctx, "htf", () => breaks(s.htf?.structure ?? [], 0, 2));
      this.layer(ctx, "structure", () => breaks(s.smc.structure, 2, 1.25));
      const labelled: number[] = [];
      s.smc.levels.forEach((l, i) => this.layer(ctx, groupOf(l), () => {
        const p = this.progress(i + 4);
        const y = this.y(l.price);
        if (y === null || !p) return;
        const x = Math.max(0, this.x(l.from));
        const color = this.levelColor(l);
        const hot = s.highlight === l.id;
        this.stroke(ctx, x, y, x + (width - x) * p, y, alpha(color, hot ? 1 : 0.7), hot ? 2.5 : 1, l.id === "MNO" ? [2, 3] : []);
        // Put the label under the line when another label already sits just above it.
        const above = !labelled.some((v) => Math.abs(v - (y - 9)) < 14);
        const ly = above ? y - 9 : y + 10;
        labelled.push(ly);
        if (p > 0.6) this.label(ctx, l.label, width - 8, ly, color, "right");
      }));
      [...s.drawings, ...(s.draft ? [s.draft] : [])].forEach((d) => this.drawUser(ctx, d, width, height));
      if (s.zoomBox) {
        const [x1, x2] = [this.x(s.zoomBox.a.time), this.x(s.zoomBox.b.time)];
        ctx.fillStyle = alpha(PALETTE.draw, 0.12);
        ctx.fillRect(Math.min(x1, x2), 0, Math.abs(x2 - x1), height);
      }
    });
  }

  private levelColor(l: KeyLevel) { return l.id === "MNO" ? PALETTE.ember : "#C9CDD6"; }

  /* ---------- trader's drawings ---------- */

  private drawUser(ctx: CanvasRenderingContext2D, d: Drawing, width: number, height: number) {
    const pts = d.points.map((p) => ({ x: this.x(p.time), y: this.y(p.price) ?? 0 }));
    if (!pts.length) return;
    const [a, b] = pts;
    const c = PALETTE.draw;
    if (d.type === "text") return this.label(ctx, d.text ?? "", a.x, a.y, PALETTE.text, "left", 13);
    if (pts.length < 2) { this.dot(ctx, a.x, a.y); return; }

    if (d.type === "trend") {
      this.stroke(ctx, a.x, a.y, b.x, b.y, c, 1.5);
      this.dot(ctx, a.x, a.y); this.dot(ctx, b.x, b.y);
    } else if (d.type === "brush" || d.type === "pattern") {
      ctx.strokeStyle = c;
      ctx.lineWidth = d.type === "brush" ? 2 : 1.5;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.setLineDash([]);
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      if (d.type === "pattern") pts.forEach((p, i) => {
        const o = pts[i ? i - 1 : 1];
        this.dot(ctx, p.x, p.y);
        this.label(ctx, "XABCD"[i], p.x, p.y + (p.y <= o.y ? -13 : 14), c, "center");
      });
    } else if (d.type === "fib") {
      const [p1, p2] = d.points;
      const x1 = Math.min(a.x, b.x);
      const x2 = Math.max(a.x, b.x, x1 + 80);
      FIBS.forEach((f, i) => {
        const price = p2.price + (p1.price - p2.price) * f;
        const y = this.y(price);
        if (y === null) return;
        const next = FIBS[i + 1];
        const y2 = next === undefined ? null : this.y(p2.price + (p1.price - p2.price) * next);
        if (y2 !== null) { ctx.fillStyle = alpha(c, i % 2 ? 0.02 : 0.05); ctx.fillRect(x1, Math.min(y, y2), x2 - x1, Math.abs(y2 - y)); }
        this.stroke(ctx, x1, y, x2, y, alpha(c, f === 0.5 || f === 0.618 ? 1 : 0.6), 1);
        this.label(ctx, `${f}  ${formatNumber(price, this.state.precision)}`, x1 + 4, y - 7, c, "left", 10);
      });
      this.stroke(ctx, a.x, a.y, b.x, b.y, alpha(c, 0.5), 1, [4, 4]);
    } else if (d.type === "measure") {
      const [p1, p2] = d.points;
      const diff = p2.price - p1.price;
      const color = diff >= 0 ? PALETTE.bull : PALETTE.bear;
      ctx.fillStyle = alpha(color, 0.12);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      this.stroke(ctx, (a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, color, 1.25);
      const bars = Math.round(this.timeToLogical(p2.time) - this.timeToLogical(p1.time));
      const text = `${diff >= 0 ? "+" : "-"}${formatNumber(Math.abs(diff), this.state.precision)} (${((diff / p1.price) * 100).toFixed(2)}%), ${bars} bars`;
      const ty = diff >= 0 ? Math.max(12, b.y - 14) : Math.min(height - 12, b.y + 14);
      this.label(ctx, text, Math.min(width - 90, Math.max(90, (a.x + b.x) / 2)), ty, color, "center", 11);
    }
  }

  /* ---------- price axis ---------- */

  /** 0 far from the pointer, 1 right under it, in the same curve the dock uses. */
  private near(y: number) { return this.swell(Math.abs(y - this.pointer.y) / 92); }
  private nearX(x: number, reach: number) { return this.swell(Math.abs(x - this.pointer.x) / reach); }
  private swell(reach: number) {
    return reach < 1 ? Math.cos((reach * Math.PI) / 2) ** 2 * this.pointer.near : 0;
  }

  /** The bars on screen, as indexes, with the pixel position of bar 0 and the space each one takes. */
  private onScreen(width: number) {
    const ts = this.chart!.timeScale();
    const gap = ts.options().barSpacing;
    const x0 = ts.logicalToCoordinate(0 as Logical) ?? 0;
    return { x0, gap, from: Math.max(0, Math.floor(-x0 / gap)), to: Math.min(this.state.candles.length - 1, Math.ceil((width - x0) / gap)) };
  }
  /** Which bars carry a date. Worked out for the whole chart at once, so dates don't jump about while it is dragged. */
  private dates(gap: number) {
    const { candles, symbol, timeframe } = this.state;
    const every = Math.ceil(84 / gap);
    const key = `${symbol} ${timeframe} ${candles[0].time} ${candles.length} ${every}`;
    if (this.marks.key !== key) this.marks = { key, list: axisMarks(candles, symbol, timeframe, every) };
    return this.marks.list;
  }
  private drawGrid(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const { x0, gap } = this.onScreen(width);
      ctx.fillStyle = PALETTE.grid;
      for (const m of this.dates(gap)) { const x = Math.round(x0 + m.index * gap); if (x >= 0 && x <= width) ctx.fillRect(x, 0, 1, height); }
    });
  }

  /** Volume along the floor of the chart. Every bar's height is its true share of the busiest bar on screen; only the light changes. */
  private drawVolume(target: Target) {
    if (!this.state.volume) return;
    const { candles } = this.state;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const { x0, gap, from, to } = this.onScreen(width);
      let most = 0;
      for (let i = from; i <= to; i++) most = Math.max(most, candles[i].volume);
      if (!most) return;
      const tall = height * 0.15;
      const w = gap > 3 ? Math.max(2, gap * 0.62) : Math.max(1, gap);
      const r = gap > 3 ? Math.min(3, w / 2) : 0;
      const rise = [new Path2D(), new Path2D()];
      const box = (path: Path2D, i: number) => {
        const h = Math.max(1.5, (candles[i].volume / most) * tall);
        path.roundRect(x0 + i * gap - w / 2, height - h, w, h, [Math.min(r, h), Math.min(r, h), 0, 0]);
      };
      for (let i = from; i <= to; i++) box(rise[candles[i].close >= candles[i].open ? 0 : 1], i);
      [PALETTE.bull, PALETTE.bear].forEach((color, k) => {
        const fill = ctx.createLinearGradient(0, height - tall, 0, height);
        fill.addColorStop(0, alpha(color, 0.75));
        fill.addColorStop(1, alpha(color, 0.16));
        ctx.fillStyle = fill;
        ctx.fill(rise[k]);
      });
      if (this.pointer.near < 0.01) return;
      const reach = Math.max(70, gap * 3);
      for (let i = Math.max(from, Math.floor((this.pointer.x - reach - x0) / gap)); i <= Math.min(to, (this.pointer.x + reach - x0) / gap); i++) {
        const one = new Path2D();
        box(one, i);
        ctx.fillStyle = alpha(candles[i].close >= candles[i].open ? PALETTE.bull : PALETTE.bear, this.nearX(x0 + i * gap, reach) * 0.85);
        ctx.fill(one);
      }
    });
  }

  /** The same ruler as the price scale, lying down. */
  private drawDates(target: Target) {
    const { candles, symbol, timeframe } = this.state;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width } }) => {
      const { x0, gap, from, to } = this.onScreen(width);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const at = this.crosshairX === null ? null : Math.round((this.crosshairX - x0) / gap);
      const pinned = at !== null && candles[at] && !this.picture ? { x: x0 + at * gap, text: barLabel(candles[at].time, symbol, timeframe) } : null;
      ctx.font = `700 11.5px ${MONO}`;
      const wide = pinned ? ctx.measureText(pinned.text).width + 20 : 0;
      const left = pinned ? Math.max(0, Math.min(width - wide, pinned.x - wide / 2)) : 0;
      const every = Math.max(1, Math.ceil(9 / gap));
      for (let i = Math.ceil(from / every) * every; i <= to; i += every) {
        const x = Math.round(x0 + i * gap);
        const k = this.nearX(x, 120);
        ctx.fillStyle = alpha(PALETTE.text, 0.14 + k * 0.6);
        ctx.fillRect(x, 0, 1, 4 + k * 5);
      }
      for (const m of this.dates(gap)) {
        const x = Math.round(x0 + m.index * gap);
        if (x < -30 || x > width + 30) continue;
        const k = this.nearX(x, 120);
        ctx.fillStyle = alpha(PALETTE.text, (m.strong ? 0.6 : 0.32) + k * 0.4);
        ctx.fillRect(x, 0, 1, 7 + k * 5);
        ctx.font = `${m.strong || k > 0.35 ? 600 : 400} ${11 + k * 2}px ${MONO}`;
        const half = ctx.measureText(m.text).width / 2;
        if (pinned && x + half > left - 6 && x - half < left + wide + 6) continue;
        ctx.fillStyle = m.strong || k > 0.05 ? alpha(PALETTE.text, 0.75 + k * 0.25) : PALETTE.muted;
        ctx.fillText(m.text, x, 20);
      }
      if (!pinned) return;
      ctx.fillStyle = PALETTE.text;
      ctx.beginPath();
      ctx.roundRect(left, 5, wide, 23, 8);
      ctx.fill();
      ctx.fillStyle = PALETTE.bg;
      ctx.font = `700 11.5px ${MONO}`;
      ctx.fillText(pinned.text, left + wide / 2, 17);
    });
  }

  /** A ruler: long marks with a price, short marks between them. */
  private drawScale(target: Target) {
    const ticks = [...this.ticks].sort((a, b) => a - b);
    if (ticks.length < 2) return;
    const gap = ticks[1] - ticks[0];
    const last = this.state.candles[this.state.candles.length - 1];
    // Whole numbers need no ".00" after them.
    const digits = ticks.every((t) => Math.abs(t - Math.round(t)) < 1e-9) ? 0 : this.state.precision;
    const taken = [this.y(last.close), this.crosshairY, ...this.state.smc.levels.map((l) => (this.fade[groupOf(l)] > 0.5 ? this.y(l.price) : null))];
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let i = -5; i < ticks.length * 5 + 5; i++) {
        const y = this.y(ticks[0] + (gap * i) / 5);
        if (y === null || y < 0 || y > height) continue;
        const major = i % 5 === 0;
        const k = this.near(y);
        ctx.fillStyle = alpha(PALETTE.text, (major ? 0.32 : 0.14) + k * 0.6);
        ctx.fillRect(0, Math.round(y), (major ? 7 : 4) + k * (major ? 9 : 7), 1);
        if (!major || taken.some((t, n) => t !== null && Math.abs(t - y + (n === 0 ? 5 : 0)) < (n < 2 ? 25 : 16))) continue;
        const text = formatNumber(ticks[0] + (gap * i) / 5, digits);
        ctx.font = `${k > 0.35 ? 600 : 400} ${11 + k * 3}px ${MONO}`;
        ctx.fillStyle = k > 0.05 ? alpha(PALETTE.text, 0.6 + k * 0.4) : PALETTE.muted;
        ctx.fillText(text, width - 9, y, width - 18);
      }
    });
  }

  private drawAxis(target: Target) {
    const { candles, countdown, precision, smc } = this.state;
    const last = candles[candles.length - 1];
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const y = this.y(last.close);
      if (!this.picture) this.onPrice(y !== null && y > -10 && y < height + 10 ? y : null, width);
      smc.levels.forEach((l) => this.layer(ctx, groupOf(l), () => {
        const ly = this.y(l.price);
        if (ly === null || (y !== null && ly > y - 20 && ly < y + 36)) return;
        ctx.fillStyle = PALETTE.panel;
        ctx.beginPath();
        ctx.roundRect(3, ly - 10, width + 8, 20, 6);
        ctx.fill();
        ctx.fillStyle = this.levelColor(l);
        ctx.fillRect(3, ly - 5, 2, 10);
        ctx.font = `500 11px ${MONO}`;
        ctx.fillText(formatNumber(l.price, precision), width / 2, ly);
      }));
      if (this.crosshairY !== null && !this.picture) {
        const price = this.series!.coordinateToPrice(this.crosshairY) as number | null;
        if (price !== null) {
          const away = (price / last.close - 1) * 100;
          const top = Math.max(0, Math.min(height - 34, this.crosshairY - 17));
          ctx.fillStyle = PALETTE.text;
          ctx.beginPath();
          ctx.roundRect(3, top, width + 8, 34, 8);
          ctx.fill();
          ctx.fillStyle = PALETTE.bg;
          ctx.font = `700 12px ${MONO}`;
          ctx.fillText(formatNumber(price, precision), width / 2 + 1, top + 12, width - 12);
          ctx.fillStyle = "#4A505C";
          ctx.font = `600 10px ${MONO}`;
          ctx.fillText(`${away >= 0 ? "+" : "-"}${Math.abs(away).toFixed(2)}%`, width / 2 + 1, top + 25);
        }
      }
      if (y === null || !this.picture) return;
      ctx.fillStyle = last.close >= last.open ? PALETTE.bull : PALETTE.bear;
      ctx.beginPath();
      ctx.roundRect(1, y - 10, width - 3, countdown ? 34 : 20, 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.bg;
      ctx.font = `600 11.5px ${MONO}`;
      ctx.fillText(formatNumber(last.close, precision), width / 2, y);
      if (countdown) { ctx.font = `500 10.5px ${MONO}`; ctx.fillText(countdown, width / 2, y + 15); }
    });
  }

  /* ---------- canvas helpers ---------- */

  private stroke(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, w: number, dash: number[] = []) {
    const snap = y1 === y2 ? Math.round(y1) + 0.5 : null;
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x1, snap ?? y1);
    ctx.lineTo(x2, snap ?? y2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  private dot(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.bg;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = PALETTE.draw;
    ctx.stroke();
  }
  /** Text on a dark plate, so it stays readable over candles. */
  private label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: "left" | "center" | "right", size = 10.5) {
    ctx.font = `600 ${size}px ${size === 13 ? FONT : MONO}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const w = ctx.measureText(text).width;
    const left = align === "left" ? x : align === "right" ? x - w : x - w / 2;
    ctx.fillStyle = alpha(PALETTE.bg, 0.78);
    ctx.fillRect(left - 3, y - size / 2 - 2, w + 6, size + 4);
    ctx.fillStyle = color;
    ctx.fillText(text, left, y + 0.5);
  }
}
