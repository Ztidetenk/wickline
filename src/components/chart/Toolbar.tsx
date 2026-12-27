"use client";
import type { RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import { ChartSpline, ChevronDown, ClipboardCopy, Download, History, LayoutGrid, Maximize, Search, Share2 } from "lucide-react";
import { AI_NAME } from "@/lib/brand";
import { chartHandle } from "@/lib/chartHandle";
import { COMMANDS, chartContext } from "@/lib/ember";
import { INDICATORS, INDICATOR_COLORS } from "@/lib/indicators";
import { layersFor } from "@/lib/layers";
import { KEYS, ariaKeys } from "@/lib/shortcuts";
import { TIMEFRAMES, ticker } from "@/lib/symbols";
import { activeTab, buildContext, useTerminal } from "@/store/terminal";
import RubberSegment from "../reactbits/RubberSegment";
import { IconButton } from "../ui/IconButton";
import { Kbd } from "../ui/Kbd";
import { EmberMark } from "../ui/Logo";
import { MenuItem, MenuLabel, MenuRule, Popover } from "../ui/Popover";
import { tip } from "../ui/Tooltips";

const textButton = "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 hover:bg-white/5";
const Rule = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />;

export function Toolbar({ workspace }: { workspace: RefObject<HTMLDivElement | null> }) {
  // Prices tick many times a second and nothing here shows them, so listen only to what is on the bar.
  const view = useTerminal(useShallow((s) => ({ replay: !!s.replay, overlaysOn: s.overlaysOn, groups: s.groups, sidebarOpen: s.sidebarOpen, rightPanel: s.rightPanel, tradeOpen: s.tradeOpen, showVolume: s.showVolume, indicators: s.indicators, tabs: s.tabs, activeTab: s.activeTab })));
  const s = useTerminal.getState();
  const tab = activeTab(s);

  const ask = (prompt: string) => { s.set({ sidebarOpen: true }); s.sendMessage(prompt); };
  const download = () => {
    const url = chartHandle.snapshot?.();
    if (!url) return s.toast("The chart is still loading.");
    Object.assign(document.createElement("a"), { href: url, download: `${ticker(tab.symbol)}-${tab.timeframe}.png` }).click();
  };
  const copy = async () => {
    const ctx = buildContext(useTerminal.getState());
    if (!ctx) return s.toast("The chart is still loading.");
    try { await navigator.clipboard.writeText(chartContext(ctx)); s.toast("Chart summary copied."); }
    catch { s.toast("Your browser blocked the clipboard."); }
  };
  const fullscreen = async () => {
    try { await (document.fullscreenElement ? document.exitFullscreen() : workspace.current?.requestFullscreen()); }
    catch { s.toast("Your browser blocked fullscreen."); }
  };

  return (
    <div role="toolbar" aria-label="Chart" className="no-bar flex h-10 shrink-0 items-center overflow-x-auto border-b border-line bg-chrome px-1.5">
      <button type="button" aria-label={`${ticker(tab.symbol)}. Open the command palette`} aria-keyshortcuts={ariaKeys(KEYS.palette)} {...tip("Search symbols and commands")} onClick={() => s.set({ dialog: "palette" })}
        className="flex h-7 shrink-0 items-center gap-2 rounded-md border border-line bg-white/[0.03] pl-2 pr-1 hover:border-edge hover:bg-white/5">
        <Search size={13} className="text-muted" /> <span className="min-w-16 text-left font-semibold">{ticker(tab.symbol)}</span> <Kbd keys={KEYS.palette} className="max-lg:hidden" />
      </button>
      <Rule />
      <RubberSegment aria-label="Timeframe" size="sm" radius={9} inset={3} className="shrink-0 max-lg:!hidden" value={tab.timeframe} items={TIMEFRAMES.map((t) => ({ value: t, label: t }))}
        onChange={(t) => { s.set({ rangeRequest: null }); s.updateTab({ timeframe: t as typeof tab.timeframe }); }} />
      <span className="contents lg:hidden"><Popover label="Timeframe" width={120} trigger={({ open, toggle }) => (
        <button type="button" aria-expanded={open} aria-label={`Timeframe ${tab.timeframe}`} onClick={toggle} className={textButton}>{tab.timeframe} <ChevronDown size={13} className="text-muted" /></button>
      )}>
        {(close) => TIMEFRAMES.map((t) => (
          <MenuItem key={t} checked={t === tab.timeframe} onClick={() => { s.set({ rangeRequest: null }); s.updateTab({ timeframe: t }); close(); }}>{t}</MenuItem>
        ))}
      </Popover></span>
      <Rule />
      <IconButton label={view.replay ? "Exit replay" : "Replay the last 120 bars"} keys={view.replay ? undefined : KEYS.replay} active={view.replay} onClick={() => (view.replay ? s.stopReplay() : s.startReplay())}><History size={15} /></IconButton>

      <Popover label="Indicators" width={232} trigger={({ open, toggle }) => (
        <button type="button" aria-expanded={open} aria-label={`Indicators, ${view.indicators.length} on`} onClick={toggle} className={textButton}><ChartSpline size={15} /> <span className="max-sm:hidden">Indicators</span>
          {view.indicators.length > 0 && <span key={view.indicators.length} className="tnum animate-pop rounded bg-white/10 px-1.5 text-[10px] leading-4">{view.indicators.length}</span>}</button>
      )}>
        {() => ([["On the candles", false], ["Below the chart", true]] as const).map(([title, pane]) => (
          <div key={title} role="group" aria-label={title}>
            <MenuLabel>{title}</MenuLabel>
            {INDICATORS.filter((i) => i.pane === pane).map((i) => (
              <MenuItem key={i.id} checked={view.indicators.includes(i.id)} hint={i.hint} icon={<i className="block h-0.5 w-3 rounded-full" style={{ background: INDICATOR_COLORS[i.id] ?? "#8F96A6" }} />} onClick={() => s.toggleIndicator(i.id)}>{i.label}</MenuItem>
            ))}
          </div>
        )).concat(view.indicators.length ? [<div key="clear"><MenuRule /><MenuItem onClick={() => s.set({ indicators: [] })}>Remove all</MenuItem></div>] : [])}
      </Popover>

      <span className="min-w-3 flex-1" />

      <Popover align="end" label={`${AI_NAME} tools`} width={250} trigger={({ open, toggle }) => (
        <button type="button" aria-expanded={open} onClick={toggle} className={textButton}><EmberMark size={13} /> {AI_NAME} <ChevronDown size={13} className="text-muted" /></button>
      )}>
        {(close) => (
          <>
            {COMMANDS.slice(0, 6).map((c) => <MenuItem key={c.cmd} onClick={() => { close(); ask(c.prompt); }}>{c.hint}</MenuItem>)}
            <MenuRule />
            <MenuLabel>Show on chart</MenuLabel>
            {layersFor(tab.symbol).map((l) => <MenuItem key={l.id} checked={view.overlaysOn && view.groups[l.id]} onClick={() => s.toggleLayer(l.id)}>{l.label}</MenuItem>)}
          </>
        )}
      </Popover>
      <Rule />
      <Popover align="end" label="Share" width={210} trigger={({ open, toggle }) => <IconButton label="Share" aria-expanded={open} onClick={toggle}><Share2 size={15} /></IconButton>}>
        {(close) => (<>
          <MenuItem icon={<Download size={14} />} onClick={() => { download(); close(); }}>Download image</MenuItem>
          <MenuItem icon={<ClipboardCopy size={14} />} onClick={() => { void copy(); close(); }}>Copy chart summary</MenuItem>
        </>)}
      </Popover>
      <Popover align="end" label="Layout" width={200} trigger={({ open, toggle }) => <IconButton label="Layout" aria-expanded={open} onClick={toggle}><LayoutGrid size={15} /></IconButton>}>
        {() => (<>
          <MenuItem checked={view.sidebarOpen} onClick={() => s.set({ sidebarOpen: !view.sidebarOpen })}>{AI_NAME} sidebar</MenuItem>
          {([["watchlist", "Watchlist"], ["alerts", "Alerts"], ["objects", "Object tree"]] as const).map(([id, name]) => (
            <MenuItem key={id} checked={view.rightPanel === id} onClick={() => s.set({ rightPanel: view.rightPanel === id ? null : id })}>{name}</MenuItem>
          ))}
          <MenuItem checked={view.tradeOpen} onClick={() => s.set({ tradeOpen: !view.tradeOpen })}>Paper trading</MenuItem>
          <MenuItem checked={view.showVolume} onClick={() => s.set({ showVolume: !view.showVolume })}>Volume bars</MenuItem>
        </>)}
      </Popover>
      <IconButton label="Fullscreen" onClick={() => void fullscreen()}><Maximize size={15} /></IconButton>
      <Rule />
      <button type="button" aria-pressed={view.tradeOpen} onClick={() => s.set({ tradeOpen: !view.tradeOpen })}
        className={`h-7 shrink-0 rounded-md border px-3 text-xs font-semibold ${view.tradeOpen ? "border-fg bg-fg text-app hover:bg-white" : "border-line hover:bg-white/5"}`}>Trade</button>
      <Popover align="end" label="Trading mode" width={240} trigger={({ open, toggle }) => (
        <button type="button" aria-expanded={open} onClick={toggle} className="ml-1.5 flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-semibold hover:bg-white/5">Paper <ChevronDown size={13} className="text-muted" /></button>
      )}>
        {(close) => (<>
          <MenuItem checked onClick={close}>Paper</MenuItem>
          <MenuItem disabled hint="Not in this build">Live</MenuItem>
        </>)}
      </Popover>
    </div>
  );
}
