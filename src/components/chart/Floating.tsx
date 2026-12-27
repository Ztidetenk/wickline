"use client";
import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import { ChevronDown, Pause, Play, StepForward, X } from "lucide-react";
import { AI_NAME } from "@/lib/brand";
import { layersFor } from "@/lib/layers";
import { barLabel, zoneOf } from "@/lib/time";
import { activeTab, useTerminal } from "@/store/terminal";
import ElasticSlider from "../reactbits/ElasticSlider";
import { IconButton } from "../ui/IconButton";
import { EmberMark } from "../ui/Logo";
import { Roll } from "../ui/Roll";
import { MenuItem, MenuRule, Popover, SwitchRow } from "../ui/Popover";

/** Which of Ember's drawings are on the chart, and how strongly they show. */
export function EmberLayers() {
  const symbol = useTerminal((s) => activeTab(s).symbol);
  const { on, groups, opacity } = useTerminal(useShallow((s) => ({ on: s.overlaysOn, groups: s.groups, opacity: s.layerOpacity })));
  const { set, toggleLayer, showOverlays } = useTerminal.getState();
  const layers = layersFor(symbol);
  const count = on ? layers.filter((l) => groups[l.id]).length : 0;
  return (
    <div data-floating className="pointer-events-auto">
      <Popover align="end" width={236} label={`${AI_NAME} layers`} trigger={({ open, toggle }) => (
        <button type="button" aria-expanded={open} onClick={toggle} className="hud flex h-7 items-center gap-2 whitespace-nowrap rounded-md px-2.5 text-xs font-medium hover:border-edge">
          <EmberMark size={12} className={count ? "" : "opacity-40 grayscale"} /> {AI_NAME} layers <span className="tnum text-[11px] text-muted"><Roll text={`${count}/${layers.length}`} /></span><ChevronDown size={12} className="text-muted" />
        </button>
      )}>
        {() => (<>
          {layers.map((l) => (
            <SwitchRow key={l.id} hint={l.hint} checked={on && groups[l.id]} onChange={() => toggleLayer(l.id)}><span className="tnum block text-xs">{l.label}</span></SwitchRow>
          ))}
          <MenuRule />
          <div className="flex items-center gap-2 px-2 text-xs text-muted">Opacity
            <ElasticSlider value={Math.round(opacity * 100)} startingValue={20} maxValue={100} isStepped stepSize={5} onChange={(v) => set({ layerOpacity: v / 100 })} leftIcon={null} rightIcon={null} valuePosition="none" ariaLabel="Opacity" maxStretch={18} className="min-w-0 flex-1 text-fg" />
            <span className="tnum w-9 text-right text-[11px] text-fg">{Math.round(opacity * 100)}%</span>
          </div>
          <MenuRule />
          <MenuItem onClick={() => showOverlays(!on)}>{on ? "Clear all" : "Show again"}</MenuItem>
        </>)}
      </Popover>
    </div>
  );
}

/** Bars over the chart rise from the bottom and drop away again. */
const BAR = { initial: { opacity: 0, y: 28, scale: 0.94 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 20, scale: 0.96, transition: { duration: 0.14 } } } as const;

export function UnsavedNotice() {
  const unsaved = useTerminal((s) => s.unsaved);
  const save = useTerminal((s) => s.saveDrawings);
  const set = useTerminal((s) => s.set);
  return (
    <AnimatePresence>{unsaved && (
    <motion.div key="unsaved" {...BAR} data-floating role="status" className="pointer-events-auto hud flex max-w-full items-center gap-3 rounded-xl py-1.5 pl-3 pr-1.5 text-xs">
      <span>This browser has unsaved chart edits for this workspace.</span>
      <button type="button" onClick={save} className="shrink-0 rounded-md bg-fg px-2.5 py-1 font-medium text-app hover:bg-white">Save a copy</button>
      <button type="button" aria-label="Dismiss" onClick={() => set({ unsaved: false })} className="rounded p-1 text-muted hover:text-fg"><X size={13} /></button>
    </motion.div>)}</AnimatePresence>
  );
}

export function ReplayBar() {
  const on = useTerminal((s) => !!s.replay);
  return <AnimatePresence>{on && <Replay key="replay" />}</AnimatePresence>;
}

function Replay() {
  const { replay: live, candles, set, stepReplay, stopReplay } = useTerminal();
  const { symbol, timeframe } = useTerminal(activeTab);
  // The last bar stays readable while this slides away.
  const kept = useRef(live);
  if (live) kept.current = live;
  const replay = kept.current;
  const playing = live?.playing;
  const time = replay && candles[replay.index]?.time;
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(stepReplay, 350);
    return () => clearInterval(t);
  }, [playing, stepReplay]);
  if (!replay) return null;
  return (
    <motion.div {...BAR} data-floating role="toolbar" aria-label="Replay" className="pointer-events-auto flex max-w-full items-center hud gap-1 rounded-xl p-1">
      <IconButton label={playing ? "Pause" : "Play"} onClick={() => set({ replay: { ...replay, playing: !playing } })}><span key={String(playing)} className="grid animate-pop place-items-center">{playing ? <Pause size={14} /> : <Play size={14} />}</span></IconButton>
      <IconButton label="Next bar" onClick={() => { set({ replay: { ...replay, playing: false } }); stepReplay(); }}><StepForward size={14} /></IconButton>
      <span className="tnum whitespace-nowrap px-2 text-[11px] text-muted">{time ? barLabel(time, symbol, timeframe) : ""}{timeframe === "1D" || timeframe === "1W" ? "" : ` ${zoneOf(symbol).label}`}</span>
      <button type="button" onClick={stopReplay} className="h-7 whitespace-nowrap rounded-md px-2 text-xs hover:bg-white/5">Exit replay</button>
    </motion.div>
  );
}
