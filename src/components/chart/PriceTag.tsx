"use client";
import { useEffect, useState, type RefObject } from "react";
import { formatCountdown } from "@/lib/format";
import { TF_SECONDS, barClose, symbolInfo } from "@/lib/symbols";
import { activeTab, useTerminal, visibleCandles } from "@/store/terminal";
import Counter from "../reactbits/Counter";

/**
 * The live price on the scale: digits roll to each new price, and the bar underneath burns down to the candle's close.
 * The chart moves it up and down itself, so `box` is positioned from the chart's own drawing.
 */
export function PriceTag({ box, onCountdown }: { box: RefObject<HTMLDivElement | null>; onCountdown: (text: string) => void }) {
  const { symbol, timeframe } = useTerminal(activeTab);
  const last = useTerminal((s) => visibleCandles(s).at(-1));
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const read = () => {
      const s = useTerminal.getState();
      const bar = s.candles.at(-1);
      const end = bar && !s.replay && s.feed !== "closed" ? barClose(bar.time, timeframe, symbol) : null;
      const next = end === null ? null : Math.max(0, end - Date.now() / 1000);
      setLeft(next);
      onCountdown(next === null ? "" : formatCountdown(next));
    };
    read();
    const t = setInterval(read, 1000);
    return () => clearInterval(t);
  }, [symbol, timeframe, onCountdown]);
  return (
    <div ref={box} aria-hidden className="pointer-events-none absolute right-0 top-0 z-[5]" style={{ visibility: "hidden" }}>
      {last && (
        <div className={`relative -mt-[13px] ml-0.5 overflow-hidden rounded-l-lg text-center font-mono text-app shadow-[0_6px_18px_-6px_rgb(0_0_0/0.9)] transition-colors ${last.close >= last.open ? "bg-bull" : "bg-bear"}`}>
          <div className="flex h-[26px] items-center justify-center">
            <Counter value={last.close} decimals={symbolInfo(symbol).precision} fontSize={12} fontWeight={700} duration={0.45} stagger={0.02} bounce={0.1} intro={false} motionBlur={false} fade={0.15} />
          </div>
          {left !== null && (
            <>
              <p className="tnum -mt-1 pb-1.5 text-[10px] font-semibold leading-3">{formatCountdown(left)}</p>
              <i className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-black/45 transition-transform duration-1000 ease-linear" style={{ transform: `scaleX(${Math.min(1, left / TF_SECONDS[timeframe])})` }} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
