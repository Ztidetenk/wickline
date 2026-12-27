"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GripVertical, Minus, X } from "lucide-react";
import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import { formatNumber, formatPct, formatPrice, formatSignedUsd } from "@/lib/format";
import { useLive } from "@/lib/live";
import { SPRING, useStill } from "@/lib/motion";
import { MAX_ORDER, MIN_ORDER } from "@/lib/validate";
import { activeTab, equity, livePrice, positionUsd, todayPnl, unrealised, useTerminal } from "@/store/terminal";
import ClickSpark, { type ClickSparkHandle } from "../reactbits/ClickSpark";
import CountUp from "../reactbits/CountUp";
import { IconButton } from "../ui/IconButton";
import { Tick } from "../ui/Tick";
import { tip } from "../ui/Tooltips";

const EDGE = 12;
const AXIS = 90; // the price scale, plus a little room
const TOP = { left: 66, right: 46 }; // below the symbol legend, or below the layers button
const PRESETS = [0.5, 1, 2] as const;

/** The paper trading panel. Drag it by its header; it settles against the nearer side. */
export function Ticket() {
  const open = useTerminal((s) => s.tradeOpen);
  const ticket = useTerminal((s) => s.ticket);
  return <AnimatePresence>{open && <Dock key={ticket.folded ? "folded" : "full"} folded={ticket.folded} />}</AnimatePresence>;
}

function Dock({ folded }: { folded: boolean }) {
  const { side, y: savedY } = useTerminal((s) => s.ticket);
  const box = useRef<HTMLElement>(null);
  const still = useStill();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const ready = useRef(false);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const move = (p: Partial<{ side: "left" | "right"; y: number; folded: boolean }>) => useTerminal.setState((s) => ({ ticket: { ...s.ticket, ...p } }));

  const limits = () => {
    const el = box.current!;
    const { clientWidth: w, clientHeight: h } = el.offsetParent as HTMLElement;
    return { right: Math.max(EDGE, w - AXIS - el.offsetWidth), bottom: Math.max(EDGE, h - el.offsetHeight - 44) };
  };
  const legend = () => (box.current!.offsetParent as HTMLElement).querySelector<HTMLElement>("[data-legend]");
  const fit = (s: "left" | "right", top: number) => {
    // The legend grows a line or two when indicators are on, and the panel stays clear of it.
    const el = s === "left" ? legend() : null;
    const first = Math.max(TOP[s], el ? el.offsetTop + el.offsetHeight + 8 : 0);
    return Math.min(Math.max(first, top), Math.max(first, limits().bottom));
  };

  useLayoutEffect(() => {
    const place = (glide: boolean) => {
      if (drag.current) return;
      const to = { x: side === "left" ? EDGE : limits().right, y: fit(side, savedY) };
      if (glide && !still) { animate(x, to.x, SPRING); animate(y, to.y, SPRING); } else { x.jump(to.x); y.jump(to.y); }
    };
    place(ready.current);
    ready.current = true;
    const seen = new ResizeObserver(() => place(false));
    seen.observe(box.current!.offsetParent!);
    const lines = new ResizeObserver(() => place(true));
    if (legend()) lines.observe(legend()!);
    seen.observe(box.current!);
    return () => { seen.disconnect(); lines.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, savedY, still]);

  const handle = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { dx: e.clientX - x.get(), dy: e.clientY - y.get() };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!drag.current) return;
      const { right, bottom } = limits();
      x.set(Math.min(right, Math.max(EDGE, e.clientX - drag.current.dx)));
      y.set(Math.min(Math.max(bottom, TOP.right), Math.max(TOP.right, e.clientY - drag.current.dy)));
    },
    onPointerUp: () => {
      if (!drag.current) return;
      drag.current = null;
      const { right } = limits();
      const next = x.get() > right / 2 && right > EDGE ? "right" : "left";
      const top = fit(next, y.get());
      // Settle even when neither value changed, for a small drag back to the same place.
      if (still) { x.jump(next === "left" ? EDGE : right); y.jump(top); } else { animate(x, next === "left" ? EDGE : right, SPRING); animate(y, top, SPRING); }
      move({ side: next, y: Math.round(top) });
    },
    onPointerCancel: () => { drag.current = null; },
    onDoubleClick: () => move({ side: "left", y: TOP.left }),
  };
  const nudge = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); move({ side: e.key === "ArrowLeft" ? "left" : "right" }); }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); move({ y: Math.round(fit(side, y.get() + (e.key === "ArrowUp" ? -24 : 24))) }); }
  };

  return (
    <motion.section ref={box} data-floating aria-label="Paper trading" style={{ x, y, originY: 0 }} initial={{ opacity: 0, scale: 0.88 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.12 } }}
      className={`hud pointer-events-auto absolute left-0 top-0 rounded-xl ${folded ? "" : "w-[300px] max-w-[calc(100%-102px)]"}`}>
      {folded ? (
        <div {...handle} className="flex cursor-grab touch-none select-none items-center active:cursor-grabbing">
          <button type="button" aria-label="Open the trading panel" onClick={() => move({ folded: false })} className="flat flex h-8 items-center gap-2 rounded-xl px-3 text-xs hover:bg-white/5"><Summary /></button>
        </div>
      ) : (
        <>
          <header {...handle} className="flex cursor-grab touch-none select-none items-center gap-1 py-1 pl-1 pr-1 active:cursor-grabbing">
            <button type="button" aria-label="Move the panel. Use the arrow keys" onKeyDown={nudge} onPointerDown={(e) => { e.stopPropagation(); const h = e.currentTarget.parentElement!; h.setPointerCapture(e.pointerId); drag.current = { dx: e.clientX - x.get(), dy: e.clientY - y.get() }; }}
              className="flat grid size-6 cursor-grab touch-none place-items-center rounded-sm text-muted"><GripVertical size={13} /></button>
            <h2 className="text-xs font-semibold">Paper trading</h2>
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted"><Money value={equity} label="Paper equity" /></span>
            <IconButton label="Fold to a pill" className="!size-6" onClick={() => move({ folded: true })}><Minus size={13} /></IconButton>
          </header>
          <Order />
          <Position />
        </>
      )}
    </motion.section>
  );
}

function Summary() {
  const { symbol } = useTerminal(activeTab);
  const held = useTerminal((s) => !!s.positions[symbol]);
  const pnl = useTerminal((s) => unrealised(s, symbol));
  return <><span className="font-semibold">Paper</span><Money value={equity} label="Paper equity" />{held && <span className={`tnum text-[11px] ${pnl >= 0 ? "text-bull" : "text-bear"}`}>{formatSignedUsd(pnl)}</span>}</>;
}

function Money({ value, label, signed }: { value: (s: ReturnType<typeof useTerminal.getState>) => number; label: string; signed?: boolean }) {
  const n = useTerminal(value);
  return <span {...tip(label)} className={`tnum text-[11px] ${signed ? (n >= 0 ? "text-bull" : "text-bear") : "text-fg"}`}><CountUp trigger="load" from={n} to={n} prefix="$" separator="," decimals={2} signed={signed} /></span>;
}

function Order() {
  const { symbol } = useTerminal(activeTab);
  const orderUsd = useTerminal((s) => s.orderUsd);
  const { set } = useTerminal.getState();
  const [draft, setDraft] = useState<string | null>(null);
  const amount = Number((draft ?? String(orderUsd)).replace(/[^\d.]/g, ""));
  const valid = amount >= MIN_ORDER && amount <= MAX_ORDER;
  const commit = () => {
    if (draft === null) return;
    if (valid) set({ orderUsd: amount });
    setDraft(null);
  };
  const place = (side: "buy" | "sell") => {
    if (draft !== null && !valid) return useTerminal.getState().toast(`Enter an amount from ${MIN_ORDER} to 1,000,000,000 USD.`);
    commit();
    useTerminal.getState().placeOrder(side);
  };
  const preset = (usd: number) => { setDraft(null); set({ orderUsd: Math.max(MIN_ORDER, Math.round(usd * 100) / 100) }); };
  return (
    <div className="space-y-1.5 px-1.5 pb-1.5">
      <Quote symbol={symbol} />
      <div className="grid grid-cols-[1fr_96px_1fr] gap-1 @max-[420px]:grid-cols-[1fr_66px_1fr]">
        <Side side="sell" onPlace={place} />
        <label className="field flex h-8 items-center rounded-md border border-line bg-app px-2">
          <input aria-label="Order amount in USD" aria-invalid={!valid} inputMode="decimal" value={draft ?? formatNumber(orderUsd, orderUsd % 1 ? 2 : 0)}
            onFocus={(e) => { setDraft(String(orderUsd)); requestAnimationFrame(() => e.target?.select()); }} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="tnum w-full min-w-0 bg-transparent text-right text-xs" />
          <span className="pl-1 text-[10px] text-muted @max-[420px]:hidden">USD</span>
        </label>
        <Side side="buy" onPlace={place} />
      </div>
      <div role="group" aria-label="Order size" className="grid grid-cols-4 gap-1">
        {PRESETS.map((p) => <Preset key={p} hint={`${p}% of your paper equity`} onClick={() => preset((equity(useTerminal.getState()) * p) / 100)}>{p}%</Preset>)}
        <Preset hint="1,000 US dollars" onClick={() => preset(1000)}>$1k</Preset>
      </div>
    </div>
  );
}
const Preset = ({ hint, onClick, children }: { hint: string; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-label={hint} {...tip(hint)} onClick={onClick} className="tnum h-6 rounded-sm border border-line text-[11px] text-muted hover:border-edge hover:bg-white/5 hover:text-fg">{children}</button>
);

/** The best bid and ask where they are published, and otherwise just the last price. */
function Quote({ symbol }: { symbol: string }) {
  const book = useLive((s) => s.book);
  const price = useTerminal((s) => livePrice(s, symbol));
  if (!book) return <p className="tnum flex h-4 items-center justify-between px-1 text-[11px] text-muted"><span>Last</span><span className="text-fg"><Tick value={price}>{price === null ? "–" : formatPrice(price, symbol)}</Tick></span></p>;
  const spread = book.ask - book.bid;
  return (
    <p className="tnum flex h-4 items-center justify-between px-1 text-[11px]">
      <span className="text-bear"><span className="sr-only">Bid </span><Tick value={book.bid}>{formatPrice(book.bid, symbol)}</Tick></span>
      <span {...tip(`Spread between bid and ask, ${formatPct((spread / book.ask) * 100, 3).slice(1)}`)} className="text-[10px] text-muted"><span className="sr-only">Spread </span>{formatPrice(spread, symbol)}</span>
      <span className="text-bull"><span className="sr-only">Ask </span><Tick value={book.ask}>{formatPrice(book.ask, symbol)}</Tick></span>
    </p>
  );
}

function Side({ side, onPlace }: { side: "buy" | "sell"; onPlace: (s: "buy" | "sell") => void }) {
  // The newest fill made since this panel opened, so an old one never flashes on load.
  const newest = useTerminal((s) => s.fills.at(-1));
  const [since] = useState(() => useTerminal.getState().fills.at(-1)?.id);
  const sparks = useRef<ClickSparkHandle>(null);
  const pulse = newest && newest.id !== since && newest.side === side ? newest.id : null;
  useEffect(() => { if (pulse) sparks.current?.spark(); }, [pulse]);
  return (
    <ClickSpark ref={sparks} sparkColor={side === "buy" ? ["#00D084", "#E6E8EC"] : ["#F23645", "#E6E8EC"]} shape="streak" sparkCount={16} sparkRadius={46} sparkSize={12} duration={650} ring>
    <button type="button" onClick={() => onPlace(side)}
      className={`relative h-8 w-full overflow-hidden whitespace-nowrap rounded-md text-xs font-semibold text-app @max-[420px]:text-[11px] ${side === "buy" ? "bg-bull hover:brightness-110" : "bg-bear hover:brightness-110"}`}>
      {side === "buy" ? "Buy Market" : "Sell Market"}
      <AnimatePresence>
        {pulse && <motion.span key={pulse} aria-hidden className="absolute inset-0 bg-white" initial={{ opacity: 0.55, scaleX: 0.2 }} animate={{ opacity: 0, scaleX: 1 }} transition={{ duration: 0.4, ease: "easeOut" }} />}
      </AnimatePresence>
    </button>
    </ClickSpark>
  );
}

function Position() {
  const { symbol } = useTerminal(activeTab);
  const pos = useTerminal((s) => s.positions[symbol]);
  const { pnl, size } = useTerminal(useShallow((s) => ({ pnl: unrealised(s, symbol), size: s.positions[symbol] ? positionUsd(s, s.positions[symbol]) : 0 })));
  const { closePosition } = useTerminal.getState();
  const others = useTerminal((s) => Object.keys(s.positions).length);
  if (!pos) return others || Math.abs(todayPnl(useTerminal.getState())) > 0.004 ? <Today /> : null;
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} className="overflow-hidden">
      <div className="flex items-center gap-2 border-t border-line px-2.5 pt-1.5 text-xs">
        <span className={`font-semibold ${pos.side === "long" ? "text-bull" : "text-bear"}`}>{pos.side === "long" ? "Long" : "Short"}</span>
        <span {...tip("Average entry")} className="tnum text-[11px] text-muted">{formatPrice(pos.entry, symbol)}</span>
        <span className={`tnum ml-auto text-[11px] ${pnl >= 0 ? "text-bull" : "text-bear"}`}><CountUp trigger="load" from={pnl} to={pnl} prefix="$" separator="," decimals={2} signed /> ({formatPct((pnl / (size || 1)) * 100)})</span>
      </div>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-1 px-1.5 py-1.5">
        <Exit key={`${symbol}-stop`} symbol={symbol} kind="stop" at={pos.stop} />
        <Exit key={`${symbol}-target`} symbol={symbol} kind="target" at={pos.target} />
        <button type="button" onClick={() => closePosition(symbol)} className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] font-medium hover:border-edge hover:bg-white/5"><X size={11} /> Flatten</button>
      </div>
      <Today />
    </motion.div>
  );
}
const Today = () => <p className="flex items-center justify-between border-t border-line px-2.5 py-1.5 text-[11px] text-muted">Today <Money value={todayPnl} label="Closed today, plus open positions" signed /></p>;

/** A stop or target price. Enter or leaving the box saves it, and an empty box removes it. */
function Exit({ symbol, kind, at }: { symbol: string; kind: "stop" | "target"; at?: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  useEffect(() => { cancelled.current = false; });
  const commit = () => {
    if (draft === null || cancelled.current) return setDraft(null);
    const text = draft.replace(/[,\s]/g, "");
    const next = text === "" ? null : Number(text);
    if (next !== (at ?? null)) useTerminal.getState().setExits(symbol, { [kind]: next });
    setDraft(null);
  };
  const name = kind === "stop" ? "SL" : "TP";
  return (
    <label {...tip(kind === "stop" ? "Stop loss. Closes the position at this price while Wickline is open" : "Take profit. Closes the position at this price while Wickline is open")} className="field flex h-7 items-center gap-1 rounded-md border border-line bg-app px-1.5">
      <span className={`text-[10px] font-semibold ${kind === "stop" ? "text-bear" : "text-bull"}`}>{name}</span>
      <input aria-label={kind === "stop" ? "Stop loss price" : "Take profit price"} inputMode="decimal" placeholder="Price" value={draft ?? (at ? formatPrice(at, symbol) : "")}
        onFocus={(e) => { setDraft(at ? String(at) : ""); requestAnimationFrame(() => e.target?.select()); }} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { cancelled.current = true; e.currentTarget.blur(); } }}
        className="tnum w-full min-w-0 bg-transparent text-right text-[11px] placeholder:text-muted" />
    </label>
  );
}
