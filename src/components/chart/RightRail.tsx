"use client";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bell, Layers, List, Search, Trash2, X } from "lucide-react";
import { sections } from "@/lib/access";
import { AI_NAME } from "@/lib/brand";
import { formatPrice, uid } from "@/lib/format";
import { KEYS } from "@/lib/shortcuts";
import { marketOf, ticker, type SymbolInfo } from "@/lib/symbols";
import { activeTab, useTerminal, type RightPanel } from "@/store/terminal";
import { SymbolRow } from "../Palette";
import BellToggle from "../reactbits/BellToggle";
import Dock from "../reactbits/Dock";
import { dockItem } from "./DrawingRail";
import AnimatedList, { type AnimatedListEntry } from "../reactbits/AnimatedList";
import { IconButton } from "../ui/IconButton";
import { Slide } from "../ui/Slide";

const ITEMS: { id: Exclude<RightPanel, null>; label: string; icon: React.ReactNode }[] = [
  { id: "watchlist", label: "Watchlist", icon: <List size={16} /> },
  { id: "alerts", label: "Alerts", icon: <Bell size={16} /> },
  { id: "objects", label: "Object tree", icon: <Layers size={16} /> },
];

export function RightRail() {
  const open = useTerminal((s) => s.rightPanel);
  const set = useTerminal((s) => s.set);
  const waiting = useTerminal((s) => s.alerts.length);
  return (
    <>
      <AnimatePresence initial={false}>
      {open && (
        <Slide key="panel" from="right" className="flex w-60 shrink-0 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20">
        <aside aria-label={ITEMS.find((i) => i.id === open)!.label} className="flex w-full flex-col border-l border-line bg-chrome">
          <header className="flex h-9 shrink-0 items-center justify-between border-b border-line pl-3 pr-1">
            <h2 key={open} className="animate-view font-medium">{ITEMS.find((i) => i.id === open)!.label}</h2>
            <IconButton label="Close panel" onClick={() => set({ rightPanel: null })}><X size={14} /></IconButton>
          </header>
          <div key={open} className={`min-h-0 flex-1 animate-view ${open === "watchlist" ? "" : "overflow-y-auto"}`}>{open === "watchlist" ? <Watchlist /> : open === "alerts" ? <Alerts /> : <Objects />}</div>
        </aside>
        </Slide>
      )}
      </AnimatePresence>
      <div className="relative z-20 w-[54px] shrink-0 bg-app max-md:hidden">
        <Dock ariaLabel="Panels" position="right" baseItemSize={31} magnification={48} distance={95} panelHeight={43} gap={5} roundness={0.55} showIndicators={false} className="!right-1.5"
          items={ITEMS.map((i) => ({ ...dockItem(i.label, KEYS[i.id], i.icon, () => set({ rightPanel: open === i.id ? null : i.id }), open === i.id), badge: i.id === "alerts" && waiting ? waiting : undefined }))} />
      </div>
    </>
  );
}

/** Rows open into the list and close out of it. */
const LEAVE = { initial: { opacity: 0, height: 0, x: 18 }, animate: { opacity: 1, height: "auto", x: 0 }, exit: { opacity: 0, height: 0, x: 18 } } as const;

type WatchEntry = AnimatedListEntry & { info: SymbolInfo; mine: boolean };

function Watchlist() {
  const added = useTerminal((s) => s.added);
  const current = useTerminal((s) => activeTab(s).symbol);
  const { set, updateTab, removeAdded } = useTerminal.getState();
  // Prices are read inside each row, so a tick never rebuilds the list.
  const items = useMemo(() => sections().flatMap((x) => [...x.symbols.map((info) => ({ info, mine: false })), ...added.filter((i) => marketOf(i.id) === x.market).map((info) => ({ info, mine: true }))]
    .map((r, i): WatchEntry => ({ ...r, id: r.info.id, title: r.info.name, heading: i ? undefined : x.label }))), [added]);
  return (
    <div className="flex h-full flex-col">
      <button type="button" onClick={() => set({ dialog: "symbol" })} className="flat row flex w-full shrink-0 items-center gap-2 border-b border-line px-3 py-2 text-left text-xs text-muted hover:bg-white/5 hover:text-fg"><Search size={13} /> Find any stock</button>
      <AnimatedList className="min-h-0 flex-1" label="Watchlist. Enter opens a chart, Delete removes a stock you added" items={items} maxHeight="100%" initialSelectedIndex={items.findIndex((i) => i.info.id === current)}
        onItemSelect={(e) => updateTab({ symbol: (e as WatchEntry).info.id })} onItemDelete={(e) => { if ((e as WatchEntry).mine) removeAdded((e as WatchEntry).info.id); }}
        renderItem={(e, _, on) => {
          const { info, mine } = e as WatchEntry;
          return (
            <div className="relative">
              {info.id === current && <span aria-hidden className="absolute left-0 top-3.5 h-4 w-0.5 rounded-full bg-fg" />}
              <SymbolRow info={info} />
              {mine && <span aria-hidden title="Remove from the watchlist" onClick={(ev) => { ev.stopPropagation(); removeAdded(info.id); }}
                className={`absolute left-0.5 top-0.5 rounded-sm bg-raised p-0.5 text-muted hover:text-fg pointer-coarse:opacity-100 ${on ? "" : "opacity-0"}`}><X size={11} /></span>}
            </div>
          );
        }} />
    </div>
  );
}

function Alerts() {
  const s = useTerminal();
  const { symbol } = activeTab(s);
  const [value, setValue] = useState("");
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(value.replace(/[,\s]/g, ""));
    if (!(price > 0)) return s.toast("Enter a price above 0.");
    s.set({ alerts: [...s.alerts, { id: uid(), symbol, price }] });
    setValue("");
  };
  return (
    <div className="p-2">
      <form onSubmit={add} className="flex gap-1">
        <input aria-label={`Alert price for ${ticker(symbol)}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={`${ticker(symbol)} price`}
          className="tnum field min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1.5 text-xs placeholder:text-muted" />
        <button className="rounded-md bg-fg px-2.5 text-xs font-medium text-app">Add</button>
      </form>
      <BellToggle size="sm" radius={10} pressed={s.agents.levels} onChange={(levels) => s.set({ agents: { ...s.agents, levels } })} offLabel="Watch key levels too" onLabel="Watching key levels" className="mt-2" />
      {s.alerts.length ? (
        <ul className="mt-2"><AnimatePresence>{s.alerts.map((a) => (
          <motion.li key={a.id} {...LEAVE} className="row flex overflow-hidden rounded transition-colors hover:bg-white/5 items-center gap-2 px-1 py-1 text-xs"><span className="flex-1">{ticker(a.symbol)}</span><span className="tnum text-[11px]">{formatPrice(a.price, a.symbol)}</span>
            <IconButton label="Delete alert" onClick={() => s.set({ alerts: s.alerts.filter((x) => x.id !== a.id) })}><Trash2 size={13} /></IconButton></motion.li>
        ))}</AnimatePresence></ul>
      ) : <p className="animate-view px-1 py-3 text-pretty text-xs text-muted">Add a price and you get a notice here when the market reaches it. Alerts run while that symbol&apos;s chart is open.</p>}
    </div>
  );
}

const NAMES = { trend: "Trendline", fib: "Fib retracement", brush: "Brush", text: "Text", pattern: "XABCD pattern", measure: "Measure" };

function Objects() {
  const s = useTerminal();
  const { symbol } = activeTab(s);
  const mine = s.drawings[symbol] ?? [];
  const embers = [
    ...(s.smc.levels.filter((l) => s.groups[l.id === "MNO" ? "open" : "levels"]).map((l) => ({ id: l.id, label: l.label as string, price: l.price }))),
    ...(s.groups.fvg ? s.smc.fvgs.map((z) => ({ id: z.id, label: z.label, price: z.direction === "bearish" ? z.bottom : z.top })) : []),
    ...[...(s.groups.structure ? s.smc.structure : []), ...(s.groups.htf ? s.htf?.structure ?? [] : [])].map((b) => ({ id: b.id, label: `${b.label} ${b.direction === "bullish" ? "↑" : "↓"}`, price: b.price })),
  ];
  return (
    <div className="p-2 text-xs">
      <h3 className="px-1 pb-1 text-muted">{AI_NAME}&apos;s drawings</h3>
      {s.overlaysOn && embers.length ? (
        <ul className="stagger" onMouseLeave={() => s.set({ highlight: null })}>{embers.map((o) => (
          <li key={o.id} onMouseEnter={() => s.set({ highlight: o.id })} className="row flex justify-between rounded px-1 py-1.5 transition-colors hover:bg-white/5"><span>{o.label}</span><span className="tnum text-[11px] text-muted">{formatPrice(o.price, symbol)}</span></li>
        ))}</ul>
      ) : <p className="px-1 py-1 text-muted">None shown.</p>}
      <h3 className="px-1 pb-1 pt-4 text-muted">Your drawings</h3>
      {mine.length ? (
        <ul><AnimatePresence>{mine.map((d) => (
          <motion.li key={d.id} {...LEAVE} className="row flex items-center justify-between overflow-hidden rounded pl-1 transition-colors hover:bg-white/5"><span className="truncate">{d.type === "text" ? d.text : NAMES[d.type]}</span>
            <IconButton label={`Delete ${NAMES[d.type]}`} disabled={s.locked} onClick={() => s.removeDrawing(d.id)}><Trash2 size={13} /></IconButton></motion.li>
        ))}</AnimatePresence></ul>
      ) : <p className="animate-view px-1 py-1 text-pretty text-muted">Pick a tool from the left rail to draw on {ticker(symbol)}.</p>}
    </div>
  );
}
