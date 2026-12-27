"use client";
import { useEffect, useState } from "react";
import { AI_NAME } from "@/lib/brand";
import { useLive } from "@/lib/live";
import { MARKET_TEXT, marketState } from "@/lib/marketStatus";
import { marketOf } from "@/lib/symbols";
import { clock, zoneOf } from "@/lib/time";
import type { Timeframe } from "@/lib/types";
import { activeTab, useTerminal } from "@/store/terminal";
import RubberSegment from "../reactbits/RubberSegment";
import { EmberMark } from "../ui/Logo";
import { Roll } from "../ui/Roll";
import { MenuLabel, Popover, SwitchRow } from "../ui/Popover";
import { tip } from "../ui/Tooltips";

const D = 86400;
const ytd = () => Date.now() / 1000 - Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000;
const RANGES: { label: string; tf: Timeframe; seconds: () => number | null }[] = [
  { label: "1D", tf: "15m", seconds: () => D }, { label: "7D", tf: "1h", seconds: () => 7 * D },
  { label: "1M", tf: "4h", seconds: () => 30 * D }, { label: "3M", tf: "4h", seconds: () => 91 * D },
  { label: "6M", tf: "1D", seconds: () => 182 * D }, { label: "YTD", tf: "1D", seconds: ytd },
  { label: "1Y", tf: "1D", seconds: () => 365 * D }, { label: "5Y", tf: "1W", seconds: () => 1826 * D },
  { label: "ALL", tf: "1W", seconds: () => null },
];

export function Footer() {
  const active = useTerminal((s) => (s.rangeRequest?.timeframe === activeTab(s).timeframe ? s.rangeRequest?.label : null));
  const agents = useTerminal((s) => s.agents);
  const { set, updateTab } = useTerminal.getState();
  const on = Number(agents.levels) + Number(agents.structure);
  return (
    <footer className="flex h-10 shrink-0 items-center gap-1 border-t border-line bg-chrome px-1.5 text-xs">
      <Popover label="Agents" width={280} trigger={({ open, toggle }) => (
        <button type="button" aria-expanded={open} onClick={toggle} className="flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2 hover:bg-white/5">
          <EmberMark size={12} /> Agents {on > 0 && <span key={on} className="tnum animate-pop rounded bg-ember/15 px-1 text-[10px] text-ember">{on}</span>}
        </button>
      )}>
        {() => (<>
          <MenuLabel>{AI_NAME} watches the open chart and tells you when</MenuLabel>
          <SwitchRow checked={agents.levels} onChange={(levels) => set({ agents: { ...agents, levels } })}>Price crosses a key level</SwitchRow>
          <SwitchRow checked={agents.structure} onChange={(structure) => set({ agents: { ...agents, structure } })}>A bar closes with a BOS or MSS</SwitchRow>
        </>)}
      </Popover>
      <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-line" />
      <div className="no-bar flex min-w-0 flex-1 overflow-x-auto">
        <RubberSegment aria-label="Date range" size="sm" radius={9} inset={3} equalSlots={false} className="tnum shrink-0" value={active ?? ""} items={RANGES.map((r) => ({ value: r.label, label: r.label }))}
          onChange={(label) => { const r = RANGES.find((x) => x.label === label)!; set({ rangeRequest: { label, timeframe: r.tf, seconds: r.seconds(), nonce: Date.now() } }); updateTab({ timeframe: r.tf }); }} />
      </div>
      {/* The chart library is free on condition that TradingView is named and linked. */}
      <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="shrink-0 px-1.5 text-[11px] text-muted hover:text-fg"><span className="max-lg:hidden">Charts by </span>TradingView</a>
      <Latency />
      <Clock />
    </footer>
  );
}

function Latency() {
  const latency = useLive((s) => s.latency);
  const feed = useTerminal((s) => s.feed);
  const symbol = useTerminal((s) => activeTab(s).symbol);
  const state = marketState(symbol, feed);
  const source = marketOf(symbol) === "india" ? "Wickline's server" : "Binance";
  const down = feed !== "simulated" && (feed === "reconnecting" || feed === "unavailable");
  const color = feed === "simulated" || latency === null ? "bg-muted" : down ? "bg-bear" : latency < 400 ? "bg-bull" : "bg-ember";
  return (
    <span tabIndex={0} {...tip(feed === "simulated" ? "Simulated prices, no connection in use" : `${MARKET_TEXT[state]}. Round trip to ${source}`, undefined, "top")} className="tnum flex shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-[11px] text-muted max-sm:hidden">
      <i className={`size-1.5 rounded-full transition-colors duration-300 ${color}`} />{feed === "simulated" ? "Simulated" : down ? "Offline" : latency === null ? "–" : <Roll text={`${latency}ms`} />}
    </span>
  );
}

function Clock() {
  const symbol = useTerminal((s) => activeTab(s).symbol);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const zone = zoneOf(symbol).label;
  return <time dateTime={now.toISOString()} {...tip(zone === "IST" ? "Time in India" : `Time in India. This chart's bars are labelled in ${zone}`, undefined, "top")} className="tnum shrink-0 pr-1 text-[11px] text-muted"><Roll text={clock(now)} /></time>;
}
