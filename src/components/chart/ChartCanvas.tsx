"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle, LineType, createChart, createSeriesMarkers, createTextWatermark,
  type IChartApi, type IPriceLine, type ISeriesApi, type ITextWatermarkPluginApi, type PriceFormat, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { chartHandle } from "@/lib/chartHandle";
import { formatNumber, formatPct, formatPrice, formatSignedUsd, formatVolume, uid } from "@/lib/format";
import { indicatorsFor, type Indicator } from "@/lib/indicators";
import { isStill } from "@/lib/motion";
import { OverlayPrimitive, PALETTE } from "@/lib/overlayPrimitive";
import { TF_SECONDS, marketOf, symbolInfo, ticker } from "@/lib/symbols";
import { barLabel, barTime } from "@/lib/time";
import type { Candle, Drawing, DrawingType, Point } from "@/lib/types";
import { activeTab, positionUsd, unrealised, useTerminal, visibleCandles } from "@/store/terminal";
import LatticeLoader from "../reactbits/LatticeLoader";
import { PriceTag } from "./PriceTag";
import { SymbolLegend } from "./SymbolLegend";

type Strand = { series: ISeriesApi<"Line"> | ISeriesApi<"Histogram">; id: string; line: number };
const bar = (c: Candle) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close });

export function ChartCanvas({ children }: { children?: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; overlay: OverlayPrimitive } | null>(null);
  const [hovered, setHovered] = useState<Candle | null>(null);
  const [textAt, setTextAt] = useState<{ x: number; y: number; point: Point } | null>(null);
  const tag = useRef<HTMLDivElement>(null);
  const onCountdown = useCallback((countdown: string) => { if (api.current) api.current.overlay.state.countdown = countdown; }, []);
  const tool = useTerminal((s) => s.tool);
  const loading = useTerminal((s) => s.feed === "loading");
  const missing = useTerminal((s) => (s.feed === "unavailable" ? ticker(activeTab(s).symbol) : null));

  /* Chart lifecycle. Reads the store directly so ticks never go through a React render. */
  useEffect(() => {
    const el = host.current!;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: PALETTE.bg }, textColor: PALETTE.muted, fontFamily: "'JetBrains Mono Variable', monospace", fontSize: 11, attributionLogo: false, panes: { separatorColor: PALETTE.line, separatorHoverColor: "#FFFFFF14", enableResize: true } },
      grid: { vertLines: { visible: false }, horzLines: { color: PALETTE.grid } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#6B7180", labelVisible: false }, horzLine: { color: "#6B7180", labelVisible: false } },
      rightPriceScale: { borderColor: PALETTE.line, scaleMargins: { top: 0.12, bottom: 0.2 }, minimumWidth: 86, ticksVisible: false },
      timeScale: { borderColor: PALETTE.line, timeVisible: true, secondsVisible: false, rightOffset: 14, minBarSpacing: 0.4,
        // The overlay draws the dates itself.
        minimumHeight: 34, ticksVisible: false, tickMarkFormatter: () => "",
      },
      localization: { timeFormatter: (time: Time) => { const { symbol, timeframe } = activeTab(useTerminal.getState()); return barLabel(Number(time), symbol, timeframe); } },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: PALETTE.bull, downColor: PALETTE.bear, wickUpColor: PALETTE.bull, wickDownColor: PALETTE.bear, borderVisible: false,
      lastValueVisible: false, priceLineStyle: LineStyle.Dotted, priceLineWidth: 1,
    });
    const markers = createSeriesMarkers(candles, []);
    const watermark = createTextWatermark(chart.panes()[0], { horzAlign: "center", vertAlign: "center", lines: [] });

    const first = useTerminal.getState();
    const overlay = new OverlayPrimitive({
      candles: [], step: 900, symbol: activeTab(first).symbol, timeframe: activeTab(first).timeframe, volume: first.showVolume, precision: 2, smc: first.smc, htf: first.htf, on: first.overlaysOn, groups: first.groups, opacity: first.layerOpacity, highlight: null,
      drawings: [], draft: null, zoomBox: null, countdown: "", scaleToLevels: true,
    });
    candles.attachPrimitive(overlay);
    api.current = { chart, overlay };
    overlay.onPrice = (y, width) => {
      const box = tag.current;
      if (!box) return;
      box.style.visibility = y === null ? "hidden" : "visible";
      box.style.width = `${width}px`;
      if (y !== null) box.style.transform = `translateY(${y.toFixed(1)}px)`;
    };
    const onPointer = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      overlay.point(e.pointerType === "mouse" ? { x: e.clientX - r.left, y: e.clientY - r.top } : null);
    };
    const offPointer = () => overlay.point(null);
    el.addEventListener("pointermove", onPointer);
    el.addEventListener("pointerleave", offPointer);

    // The chart still chooses the round prices; the overlay draws them. Strips under the chart keep their own labels.
    const priceFormat = (precision: number): PriceFormat => ({
      type: "custom", minMove: 1 / 10 ** precision, formatter: (v: number) => formatNumber(v, precision),
      tickmarksFormatter: (prices: readonly number[]) => { overlay.ticks = prices.map(Number); return prices.map(() => ""); },
    });

    /* Indicators: one series per line, rebuilt only when the set of them changes. */
    let strands: Strand[] = [];
    let titles: { ind: string; mark: ITextWatermarkPluginApi<Time> }[] = [];
    let shape = "";
    let growing = 0;
    const plot = (ind: Indicator, line: number, i: number, all: Candle[]) => {
      const { values, colors, bars } = ind.lines[line];
      const v = values[i];
      if (v === null || v === undefined) return null;
      const time = all[i].time as UTCTimestamp;
      return colors || bars ? { time, value: v, color: colors?.[i] } : { time, value: v };
    };
    const build = (list: Indicator[], precision: number) => {
      cancelAnimationFrame(growing);
      const had = new Set(strands.map((x) => x.id));
      strands.forEach((x) => chart.removeSeries(x.series));
      strands = [];
      titles = [];
      const fresh: { strand: Strand; color: string }[] = [];
      let pane = 0;
      for (const ind of list) {
        if (ind.pane) pane++;
        const at = ind.pane ? pane : 0;
        const format: PriceFormat = ind.guides
          // These only run from 0 to 100, so the scale doesn't label anything outside that.
          ? { type: "custom", minMove: 0.1, formatter: (v: number) => v.toFixed(1), tickmarksFormatter: (v: readonly number[]) => v.map((x) => (Number(x) < 0 || Number(x) > 100 ? "" : Number(x).toFixed(0))) }
          : ind.pane ? { type: "price", precision: ind.digits ?? precision, minMove: 1 / 10 ** (ind.digits ?? precision) } : priceFormat(precision);
        ind.lines.forEach((l, line) => {
          const base = { priceFormat: format, priceLineVisible: false, lastValueVisible: ind.pane && !l.bars, color: l.color };
          const series = l.bars ? chart.addSeries(HistogramSeries, base, at)
            : chart.addSeries(LineSeries, { ...base, lineWidth: ind.pane ? 1 : 2, lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid, lineType: ind.id === "supertrend" ? LineType.WithSteps : LineType.Simple, crosshairMarkerRadius: 3,
              ...(ind.guides ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) } : {}) }, at);
          if (line === 0) ind.guides?.forEach((price) => series.createPriceLine({ price, color: "#8F96A666", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: "" }));
          const strand = { series, id: ind.id, line };
          strands.push(strand);
          if (!had.has(ind.id) && !l.colors) fresh.push({ strand, color: l.color });
        });
        if (ind.pane) {
          chart.priceScale("right", at).applyOptions({ scaleMargins: { top: 0.2, bottom: 0.08 } });
          titles.push({ ind: ind.id, mark: createTextWatermark(chart.panes()[at], { horzAlign: "left", vertAlign: "top", lines: [] }) });
        }
      }
      const panes = chart.panes();
      const last = panes.length - 1;
      const grows = last > 0 && !had.has(list.filter((x) => x.pane).at(-1)!.id);
      panes[0].setStretchFactor(4);
      panes.slice(1).forEach((p) => p.setStretchFactor(1));
      if (isStill() || (!fresh.length && !grows)) return;
      // New lines fade in, and a new strip opens from the bottom.
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - start) / 380));
        const ease = 1 - (1 - t) ** 3;
        fresh.forEach(({ strand, color }) => strand.series.applyOptions({ color: color + Math.round(ease * 255).toString(16).padStart(2, "0") }));
        if (grows) panes[last].setStretchFactor(0.15 + 0.85 * ease);
        growing = t < 1 ? requestAnimationFrame(step) : 0;
      };
      step(start);
    };
    /** Names each strip and shows its readings for the bar under the pointer, or the latest one. */
    const nameStrips = (list: Indicator[], i: number) => titles.forEach(({ ind, mark }) => {
      const it = list.find((x) => x.id === ind);
      if (!it) return;
      const digits = it.digits ?? symbolInfo(activeTab(useTerminal.getState()).symbol).precision;
      const text = it.lines.map((l) => { const v = l.values[i]; return `${it.lines.length > 1 ? `${l.name} ` : ""}${v === null || v === undefined ? "–" : formatNumber(v, digits)}`; }).join("   ");
      mark.applyOptions({ lines: [{ text: `${it.name}   ${text}`, color: "#A9AFBC", fontSize: 11, fontFamily: "'JetBrains Mono Variable', monospace" }] });
    });
    const study = (s: ReturnType<typeof useTerminal.getState>, all: Candle[]) => { const t = activeTab(s); return indicatorsFor(s.indicators, all, t.symbol, t.timeframe); };
    let shownStudy: Indicator[] = [];

    let shownKey = "";
    let shownNonce = 0;
    let positionLine: IPriceLine | null = null;
    let alertLines: IPriceLine[] = [];
    let exitLines: IPriceLine[] = [];

    const frame = (s: ReturnType<typeof useTerminal.getState>, all: Candle[]) => {
      const count = all.length;
      const r = s.rangeRequest;
      const ts = chart.timeScale();
      const tf = activeTab(s).timeframe;
      if (r && r.timeframe === tf) {
        shownNonce = r.nonce;
        // Counted from the bars themselves, because exchanges close at night and at weekends.
        const from = (all[count - 1]?.time ?? 0) - (r.seconds ?? Infinity);
        const bars = Math.max(1, count - all.findIndex((c) => c.time > from));
        ts.setVisibleLogicalRange({ from: count - bars, to: count + Math.max(4, bars * 0.06) });
      } else {
        const bars = Math.min(150, Math.max(50, el.clientWidth / 8));
        ts.setVisibleLogicalRange({ from: count - bars, to: count + 14 });
      }
      chart.priceScale("right").applyOptions({ autoScale: true });
    };

    const paintWatermark = () => {
      const s = useTerminal.getState();
      const { symbol, timeframe } = activeTab(s);
      watermark.applyOptions({ visible: s.showWatermark, lines: [{ text: `${ticker(symbol)} · ${timeframe}`, color: "#8F96A60F", fontSize: Math.min(84, el.clientWidth / 11), fontFamily: "'Inter Variable', sans-serif", fontStyle: "600" }] });
    };
    chart.timeScale().subscribeSizeChange(paintWatermark);

    const apply = (s: ReturnType<typeof useTerminal.getState>, p: ReturnType<typeof useTerminal.getState> | null) => {
      const { symbol, timeframe } = activeTab(s);
      const info = symbolInfo(symbol);
      const all = visibleCandles(s);
      const viewKey = s.dataKey.split("~").slice(0, 2).join("~");
      const swapped = !p || p.dataKey !== s.dataKey || !!p.replay !== !!s.replay;

      if (swapped) {
        candles.applyOptions({ priceFormat: priceFormat(info.precision) });
        // Old readings would add their own dates to the new chart.
        strands.forEach((x) => x.series.setData([]));
        const keep = shownKey === viewKey ? chart.timeScale().getVisibleLogicalRange() : null;
        candles.setData(all.map(bar));
        setHovered(null);
        if (all.length) {
          if (keep) {
            // Same chart, new data: hold the view, unless replay just cut the bars out of it.
            const shift = s.replay && !p?.replay ? keep.to - (all.length + 14) : 0;
            chart.timeScale().setVisibleLogicalRange({ from: keep.from - shift, to: keep.to - shift });
          } else frame(s, all);
          if (shownKey !== viewKey) overlay.reveal();
          shownKey = viewKey;
        }
      } else if (s.replay ? s.replay.index !== p.replay?.index : s.candles !== p.candles) {
        const last = all[all.length - 1];
        if (last) candles.update(bar(last));
      }
      const moved = swapped || p.indicators !== s.indicators || (s.replay ? s.replay.index !== p.replay?.index : s.candles !== p.candles);
      if (moved) {
        const list = all.length ? study(s, all) : [];
        const next = all.length ? `${s.indicators.join()} ${info.precision}` : shape;
        const rebuilt = next !== shape;
        if (rebuilt) { shape = next; build(list, info.precision); }
        for (const x of strands) {
          const ind = list.find((i) => i.id === x.id);
          if (!ind) continue;
          if (swapped || rebuilt) x.series.setData(all.flatMap((_, i) => plot(ind, x.line, i, all) ?? []));
          else { const d = plot(ind, x.line, all.length - 1, all); if (d) x.series.update(d); }
        }
        shownStudy = list;
        nameStrips(list, all.length - 1);
      }
      if (s.rangeRequest && s.rangeRequest.nonce !== shownNonce && s.rangeRequest.timeframe === timeframe && viewKey === `${symbol}~${timeframe}`) frame(s, all);

      if (swapped || p.showWatermark !== s.showWatermark || activeTab(p) !== activeTab(s))
        paintWatermark();

      overlay.update({
        candles: all, step: TF_SECONDS[timeframe], symbol, timeframe, volume: s.showVolume, precision: info.precision, smc: s.smc, htf: s.htf, on: s.overlaysOn, groups: s.groups, opacity: s.layerOpacity,
        highlight: s.highlight, drawings: s.hideDrawings ? [] : s.drawings[symbol] ?? [], scaleToLevels: timeframe === "15m" || timeframe === "1h",
      });
      if (p && p.revealNonce !== s.revealNonce) overlay.reveal();

      /* Paper position: an entry line whose title carries live P&L. */
      const pos = all.length ? s.positions[symbol] : undefined;
      if (!pos) { if (positionLine) { candles.removePriceLine(positionLine); positionLine = null; } }
      else {
        const pnl = unrealised(s, symbol);
        const opts = {
          price: pos.entry, color: pos.side === "long" ? PALETTE.bull : PALETTE.bear, axisLabelTextColor: PALETTE.bg, lineWidth: 1 as const, lineStyle: LineStyle.Dashed, axisLabelVisible: true,
          title: `${pos.side === "long" ? "Long" : "Short"} ${formatNumber(positionUsd(s, pos), 0)} USD  ${formatSignedUsd(pnl)}`,
        };
        if (positionLine) positionLine.applyOptions(opts); else positionLine = candles.createPriceLine(opts);
      }
      if (swapped || p.positions !== s.positions) {
        exitLines.forEach((l) => candles.removePriceLine(l));
        exitLines = ([["stop", "Stop", PALETTE.bear], ["target", "Target", PALETTE.bull]] as const).flatMap(([key, title, color]) =>
          pos?.[key] ? [candles.createPriceLine({ price: pos[key], color, axisLabelTextColor: PALETTE.bg, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title })] : []);
      }
      if (swapped || p.alerts !== s.alerts) {
        alertLines.forEach((l) => candles.removePriceLine(l));
        alertLines = all.length ? s.alerts.filter((a) => a.symbol === symbol).map((a) =>
          candles.createPriceLine({ price: a.price, color: PALETTE.muted, axisLabelTextColor: PALETTE.bg, lineWidth: 1, lineStyle: LineStyle.SparseDotted, axisLabelVisible: true, title: "Alert" })) : [];
      }
      if (swapped || p.fills !== s.fills) {
        const t0 = all[0]?.time ?? Infinity;
        // In replay, trades made after the bar on screen haven't happened yet.
        const t1 = s.replay ? s.candles[s.replay.index + 1]?.time ?? Infinity : Infinity;
        markers.setMarkers(s.fills.filter((f) => f.symbol === symbol)
          // The bar that was open at the time, or the last one before it if the market was closed.
          .filter((f) => f.time >= t0 && f.time < t1).map((f) => ({ f, t: all.findLast((c) => c.time <= f.time)!.time }))
          .map(({ f, t }): SeriesMarker<Time> => ({
            time: t as UTCTimestamp, position: f.side === "buy" ? "belowBar" : "aboveBar", shape: f.side === "buy" ? "arrowUp" : "arrowDown", color: f.side === "buy" ? PALETTE.bull : PALETTE.bear,
          })));
      }
    };

    apply(first, null);
    const unsubscribe = useTerminal.subscribe((s, p) => apply(s, p));

    chart.subscribeCrosshairMove((e) => {
      const s = useTerminal.getState();
      const box = tip.current;
      if (!box) return; // The chart is being taken down, for example on the way to the home page.
      const c = e.time !== undefined && e.point ? s.candles[Math.round(overlay.timeToLogical(Number(e.time)))] ?? null : null;
      setHovered(c);
      const strip = e.paneIndex ?? 0;
      // Heights count from the top of the strip the pointer is in, and only the candles' own has prices.
      overlay.crosshair(e.point ? { x: e.point.x, y: strip ? null : e.point.y } : null);
      if (titles.length) nameStrips(shownStudy, c ? s.candles.indexOf(c) : (shownStudy[0]?.lines[0].values.length ?? 1) - 1);
      const above = strip ? chart.panes().slice(0, strip).reduce((sum, x) => sum + x.getHeight() + 1, 0) : 0;
      if (!c || !e.point) { box.style.opacity = "0"; return; }
      const { symbol, timeframe } = activeTab(s);
      const change = (c.close / c.open - 1) * 100;
      box.replaceChildren(...([
        [barLabel(c.time, symbol, timeframe), PALETTE.muted],
        [formatPrice(c.close, symbol), PALETTE.text],
        [`${formatPct(change)}  Vol ${formatVolume(c.volume)}`, change >= 0 ? PALETTE.bull : PALETTE.bear],
      ] as const).map(([t, color]) => Object.assign(document.createElement("div"), { textContent: t, style: `color:${color}` })));
      const flip = e.point.x + 170 > chart.timeScale().width();
      box.style.transform = `translate(${flip ? e.point.x - 158 : e.point.x + 16}px, ${Math.max(4, Math.min(above + e.point.y + 16, el.clientHeight - 100))}px)`;
      box.style.opacity = "1";
    });

    // Canvas text needs the web fonts in memory before the first real paint.
    let alive = true;
    void Promise.all(["11px 'JetBrains Mono Variable'", "600 11px 'Inter Variable'"].map((f) => document.fonts.load(f))).then(() => {
      if (alive) chart.applyOptions({ layout: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', monospace" } });
    });

    chartHandle.snapshot = () => {
      overlay.picture = true;
      try { return chart.takeScreenshot(true).toDataURL("image/png"); } finally { overlay.picture = false; }
    };
    let flash: ReturnType<typeof setTimeout>;
    chartHandle.focus = (id) => {
      const { smc, htf, set } = useTerminal.getState();
      const o = [...smc.levels, ...smc.fvgs, ...smc.structure, ...(htf?.structure ?? [])].find((x) => x.id === id);
      const view = chart.timeScale().getVisibleLogicalRange();
      if (!o || !view) return false;
      // PDH, PDL and the open always run to the right edge, so only the others can start out of sight.
      const at = overlay.timeToLogical(o.from);
      if (o.kind !== "level" && (at < view.from || at > view.to)) {
        const from = at - (view.to - view.from) * 0.3;
        chart.timeScale().setVisibleLogicalRange({ from, to: from + (view.to - view.from) });
      }
      const price = o.kind === "fvg" ? (o.top + o.bottom) / 2 : o.price;
      const scale = chart.priceScale("right");
      const range = scale.getVisibleRange();
      if (range && (price < range.from || price > range.to)) {
        const pad = (Math.max(range.to, price) - Math.min(range.from, price)) * 0.08;
        scale.setVisibleRange({ from: Math.min(range.from, price - pad), to: Math.max(range.to, price + pad) });
      }
      set({ highlight: id });
      clearTimeout(flash);
      flash = setTimeout(() => { if (useTerminal.getState().highlight === id) set({ highlight: null }); }, 1800);
      return true;
    };
    return () => { alive = false; cancelAnimationFrame(growing); unsubscribe(); el.removeEventListener("pointermove", onPointer); el.removeEventListener("pointerleave", offPointer); clearTimeout(flash); delete chartHandle.snapshot; delete chartHandle.focus; api.current = null; chart.remove(); };
  }, []);

  /* Drawing tools. */
  useEffect(() => {
    const el = host.current!;
    const { chart, overlay } = api.current!;
    const drawing = tool !== "cursor";
    chart.applyOptions({
      handleScroll: { pressedMouseMove: !drawing, horzTouchDrag: !drawing, vertTouchDrag: !drawing, mouseWheel: true },
      crosshair: { mode: CrosshairMode.Normal },
    });
    el.style.touchAction = drawing ? "none" : "";
    if (!drawing) return;

    const store = useTerminal.getState;
    const series = chart.panes()[0].getSeries()[0] as ISeriesApi<"Candlestick">;
    let draft: Drawing | null = null;
    let zoomFrom: Point | null = null;
    let down: { x: number; y: number; fresh: boolean } | null = null;

    const locate = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (!overlay.state.candles.length || x > chart.timeScale().width() || y > chart.panes()[0].getHeight()) return null;
      const raw = overlay.xToLogical(x);
      const logical = tool === "brush" ? raw : Math.round(raw);
      let price = series.coordinateToPrice(y) as number | null;
      if (price === null) return null;
      const c = overlay.state.candles[logical];
      if (store().magnet && c && tool !== "brush" && tool !== "text") {
        const near = [c.open, c.high, c.low, c.close].map((v) => ({ v, d: Math.abs((series.priceToCoordinate(v) ?? 1e9) - y) })).sort((a, b) => a.d - b.d)[0];
        if (near.d < 28) price = near.v;
      }
      return { x, y, point: { time: overlay.logicalToTime(logical), price } };
    };
    const show = () => overlay.update({ draft });
    const finish = () => {
      if (draft) store().addDrawing(draft);
      draft = null;
      show();
      if (tool !== "brush") store().set({ tool: "cursor" });
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("[data-floating]")) return;
      const at = locate(e);
      if (!at) return;
      if (tool === "text") { e.preventDefault(); return setTextAt(at); }
      if (tool === "zoom") { zoomFrom = at.point; down = { x: at.x, y: at.y, fresh: true }; return; }
      if (tool === "brush") { draft = { id: uid(), type: "brush", points: [at.point] }; down = { x: at.x, y: at.y, fresh: true }; return; }
      if (!draft) {
        draft = { id: uid(), type: tool as DrawingType, points: [at.point, at.point] };
        down = { x: at.x, y: at.y, fresh: true };
        return show();
      }
      draft = { ...draft, points: [...draft.points.slice(0, -1), at.point] };
      if (tool !== "pattern" || draft.points.length === 5) return finish();
      draft = { ...draft, points: [...draft.points, at.point] };
      show();
    };
    const onMove = (e: PointerEvent) => {
      const at = locate(e);
      if (!at) return;
      if (tool === "zoom") { if (zoomFrom) overlay.update({ zoomBox: { a: zoomFrom, b: at.point } }); return; }
      if (!draft || (tool === "brush" && !down)) return;
      draft = { ...draft, points: tool === "brush" ? [...draft.points, at.point] : [...draft.points.slice(0, -1), at.point] };
      show();
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      const at = locate(e);
      const moved = at && Math.hypot(at.x - down.x, at.y - down.y) > 6;
      down = null;
      if (tool === "zoom") {
        if (zoomFrom && at && moved) {
          const [a, b] = [overlay.timeToLogical(zoomFrom.time), overlay.timeToLogical(at.point.time)].sort((x, y) => x - y);
          if (b - a >= 2) chart.timeScale().setVisibleLogicalRange({ from: a, to: b });
        }
        zoomFrom = null;
        overlay.update({ zoomBox: null });
        if (moved) store().set({ tool: "cursor" });
      } else if (tool === "brush") {
        if (draft && draft.points.length > 2) finish(); else { draft = null; show(); }
      } else if (moved && tool !== "pattern") finish(); // press, drag, release also works
    };
    el.addEventListener("pointerdown", onDown);
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      overlay.update({ draft: null, zoomBox: null });
      setTextAt(null);
    };
  }, [tool]);

  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      <div ref={host} className="absolute inset-0" role="img" aria-label="Candlestick chart" />
      <div ref={tip} aria-hidden className="tnum pointer-events-none absolute left-0 top-0 z-10 rounded-md border border-line bg-panel px-2 py-1 text-[11px] leading-4 opacity-0 transition-opacity duration-150" />
      <PriceTag box={tag} onCountdown={onCountdown} />
      {loading && <div className="pointer-events-none absolute inset-0 grid place-items-center"><LatticeLoader label="Loading candles" /></div>}
      {missing && <p role="status" className="absolute inset-0 grid animate-view place-items-center px-6 text-center text-muted">Prices for {missing} couldn&apos;t be loaded. Trying again…</p>}
      <div className="@container pointer-events-none absolute inset-0 z-10">
        <SymbolLegend hovered={hovered} />
        {children}
      </div>
      {textAt && (
        <input data-floating autoFocus aria-label="Chart text" placeholder="Type, then Enter" maxLength={80}
          className="absolute z-20 w-40 animate-pop rounded border border-fg/50 bg-panel px-1.5 py-1 text-[13px]" style={{ left: textAt.x, top: textAt.y - 14 }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const text = e.currentTarget.value.trim();
            const s = useTerminal.getState();
            if (text) s.addDrawing({ id: uid(), type: "text", points: [textAt.point], text });
            s.set({ tool: "cursor" });
          }} />
      )}
    </div>
  );
}
