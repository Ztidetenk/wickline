"use client";
import { useShallow } from "zustand/react/shallow";
import { Brush, Crosshair, Eye, EyeOff, Lock, LockOpen, Magnet, Pause, Play, Ruler, Trash2, TrendingUp, Type, ZoomIn } from "lucide-react";
import { AI_NAME } from "@/lib/brand";
import { KEYS, TOOL_KEYS, ariaKeys, type Keys } from "@/lib/shortcuts";
import type { Tool } from "@/lib/types";
import { useTerminal } from "@/store/terminal";
import Dock, { type DockItemData } from "../reactbits/Dock";
import { toggleEmber, toggleReplay } from "../Shortcuts";
import { Kbd } from "../ui/Kbd";
import { EmberMark } from "../ui/Logo";

const FibIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.3" fill="none" aria-hidden><path d="M1.5 3h13M1.5 7h13M1.5 10h13M1.5 13.5h13" /></svg>
);
const PatternIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.3" fill="none" aria-hidden><path d="m1.5 12.5 3-9 3.5 6 3-4.5 3.5 8.5" /></svg>
);
/** Looking, lines, notes. A hairline separates each group. */
const TOOLS: { id: Tool; label: string; icon: React.ReactNode }[][] = [
  [{ id: "cursor", label: "Crosshair", icon: <Crosshair size={15} /> }, { id: "zoom", label: "Zoom in: drag across bars", icon: <ZoomIn size={15} /> }],
  [
    { id: "trend", label: "Trendline: click two points", icon: <TrendingUp size={15} /> },
    { id: "fib", label: "Fib retracement: click two points", icon: <FibIcon /> },
    { id: "pattern", label: "XABCD pattern: click five points", icon: <PatternIcon /> },
    { id: "measure", label: "Measure: click two points", icon: <Ruler size={15} /> },
  ],
  [{ id: "brush", label: "Brush: drag to draw", icon: <Brush size={15} /> }, { id: "text", label: "Text: click to place", icon: <Type size={15} /> }],
];
const RULE: DockItemData = { separator: true };

/** One dock button, with its shortcut beside the label. */
export const dockItem = (label: string, keys: Keys | undefined, icon: React.ReactNode, onClick: () => void, on?: boolean): DockItemData =>
  ({ label, icon, onClick, active: on, pressed: on, shortcut: keys && ariaKeys(keys), hint: keys && <Kbd keys={keys} /> });

export function DrawingRail() {
  const v = useTerminal(useShallow((s) => ({ tool: s.tool, magnet: s.magnet, locked: s.locked, hidden: s.hideDrawings, ember: s.overlaysOn, playing: !!s.replay?.playing })));
  const { set, clearDrawings } = useTerminal.getState();
  const items: DockItemData[] = [
    dockItem(`${v.ember ? "Remove" : "Show"} ${AI_NAME}'s drawings`, KEYS.ember, <EmberMark size={15} className={v.ember ? "" : "scale-90 opacity-40"} />, toggleEmber),
    dockItem(v.playing ? "Pause replay" : "Play replay", KEYS.replay, v.playing ? <Pause size={14} /> : <Play size={14} />, toggleReplay),
    ...TOOLS.flatMap((group) => [RULE, ...group.map((t) => {
      const on = v.tool === t.id;
      return dockItem(t.label, TOOL_KEYS[t.id], t.icon, () => set({ tool: on ? "cursor" : t.id, hideDrawings: false }), on);
    })]),
    RULE,
    dockItem("Magnet: snap to open, high, low, close", KEYS.magnet, <Magnet size={15} />, () => set({ magnet: !v.magnet }), v.magnet),
    dockItem("Lock drawings", KEYS.lock, v.locked ? <Lock size={15} /> : <LockOpen size={15} />, () => set({ locked: !v.locked }), v.locked),
    dockItem("Hide my drawings", KEYS.hide, v.hidden ? <EyeOff size={15} /> : <Eye size={15} />, () => set({ hideDrawings: !v.hidden }), v.hidden),
    dockItem("Delete my drawings", KEYS.erase, <Trash2 size={15} />, clearDrawings),
  ];
  return (
    <div className="relative z-20 w-[54px] shrink-0 bg-app">
      <Dock ariaLabel="Drawing tools" position="left" items={items} baseItemSize={31} magnification={48} distance={95} panelHeight={43} gap={5} roundness={0.55} showIndicators={false} className="!left-1.5" />
    </div>
  );
}
