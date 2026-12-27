"use client";
import { useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { indicatorsFor } from "@/lib/indicators";
import { formatPct, formatPrice, formatVolume } from "@/lib/format";
import { exchangeOf, marketOf, symbolInfo, ticker } from "@/lib/symbols";
import type { Candle } from "@/lib/types";
import { activeTab, useTerminal, visibleCandles } from "@/store/terminal";
import { MARKET_TEXT, marketState } from "@/lib/marketStatus";
import { CoinIcon } from "../ui/CoinIcon";
import { StatusDot } from "../ui/StatusDot";

export function SymbolLegend({ hovered }: { hovered: Candle | null }) {
  const { symbol, timeframe } = useTerminal(activeTab);
  const feed = useTerminal((s) => s.feed);
  const replaying = useTerminal((s) => !!s.replay);
  const last = useTerminal((s) => (s.replay ? visibleCandles(s).at(-1) : s.candles.at(-1)));
  const c = hovered ?? last;
  const state = marketState(symbol, feed);
  const text = replaying ? "Replay" : feed === "reconnecting" ? "Reconnecting" : MARKET_TEXT[state];
  const up = c ? c.close >= c.open : true;
  const lines = useIndicators(false);
  const at = hovered ? lines.candles.findIndex((x) => x.time === hovered.time) : lines.candles.length - 1;
  return (
    <div data-legend className="absolute left-3 top-2.5 max-w-[calc(100%-100px)] space-y-1">
      <div key={`${symbol} ${timeframe}`} className="flex animate-view items-center gap-2 text-sm">
        <CoinIcon symbol={symbol} size={18} />
        <span className="font-semibold">{ticker(symbol)}</span>
        {marketOf(symbol) !== "crypto" && <span className="truncate @max-[640px]:hidden">{symbolInfo(symbol).name}</span>}
        <span className="text-muted @max-[520px]:hidden" title={marketOf(symbol) === "us" ? "A Binance contract that follows the share price around the clock. It can differ a little from the price on Nasdaq or NYSE." : undefined}>{exchangeOf(symbol)}</span><span className="tnum text-xs text-muted">{timeframe}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted"><StatusDot state={replaying ? "closed" : state} />{text}</span>
      </div>
      {c && (
        <p className="tnum flex gap-x-2.5 whitespace-nowrap text-[11px] leading-4 text-muted @max-[420px]:gap-x-1.5 @max-[420px]:text-[10px]">
          {([["O", c.open], ["H", c.high], ["L", c.low], ["C", c.close]] as const).map(([k, v]) => (
            <span key={k} className={k === "O" ? "@max-[345px]:hidden" : undefined}>{k} <span className={up ? "text-bull" : "text-bear"}>{formatPrice(v, symbol)}</span></span>
          ))}
          <span className="@max-[520px]:hidden">Δ <span className={up ? "text-bull" : "text-bear"}>{formatPct((c.close / c.open - 1) * 100)}</span></span>
          <span className="@max-[620px]:hidden">Vol <span className="text-fg">{c.volume ? formatVolume(c.volume) : "–"}</span></span>
        </p>
      )}
      <ul aria-label="Indicators on the chart" className="flex flex-wrap gap-x-3 gap-y-0.5 @max-[420px]:hidden">
        <AnimatePresence initial={false}>
          {lines.list.map((ind) => (
            <motion.li key={ind.id} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} className="tnum flex items-center gap-1.5 whitespace-nowrap text-[11px] leading-4 text-muted">
              <i className="w-3" style={{ borderTop: `2px ${ind.lines[0].dashed ? "dashed" : "solid"} ${ind.lines[0].colors?.[at] ?? ind.lines[0].color}` }} />{ind.name}
              <span className="text-fg">{ind.lines.map((l) => l.values[at]).map((v) => (v === null || v === undefined ? "–" : formatPrice(v, symbol))).join("  ")}</span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}

/** The switched-on indicators that share the candles' scale, or the ones with a strip of their own. */
function useIndicators(pane: boolean) {
  const { symbol, timeframe } = useTerminal(activeTab);
  const ids = useTerminal((s) => s.indicators);
  const all = useTerminal((s) => s.candles);
  const index = useTerminal((s) => s.replay?.index);
  const candles = useMemo(() => (index === undefined ? all : all.slice(0, index + 1)), [all, index]);
  return { candles, list: indicatorsFor(ids, candles, symbol, timeframe).filter((i) => i.pane === pane) };
}
