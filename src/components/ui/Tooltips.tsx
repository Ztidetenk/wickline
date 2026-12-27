"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useSpring } from "motion/react";
import type { Keys } from "@/lib/shortcuts";
import { SPRING } from "@/lib/motion";
import { Kbd } from "./Kbd";

type Side = "top" | "bottom" | "left" | "right";
interface Tip { text: string; keys: Keys; side: Side; x: number; y: number }

/** Attributes that give any element a tooltip. One shared layer draws them all, so a toolbar of buttons costs nothing extra. */
export const tip = (text: string, keys?: Keys, side: Side = "bottom") => ({ "data-tip": text, "data-tip-keys": keys?.join(" "), "data-tip-side": side });

const GAP = 8;
const PULL = 0.14;

export function Tooltips() {
  const [shown, setShown] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const x = useSpring(0, SPRING);
  const y = useSpring(0, SPRING);

  useEffect(() => {
    let el: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let warmUntil = 0;
    const hide = () => {
      clearTimeout(timer);
      if (el) warmUntil = performance.now() + 400;
      el = null;
      setShown(null);
    };
    const show = (target: HTMLElement) => {
      clearTimeout(timer);
      el = target;
      timer = setTimeout(() => {
        if (el !== target || !target.isConnected) return;
        const r = target.getBoundingClientRect();
        const side = (target.dataset.tipSide ?? "bottom") as Side;
        x.jump(0); y.jump(0);
        setShown({
          text: target.dataset.tip!, keys: target.dataset.tipKeys?.split(" ") ?? [], side,
          x: side === "left" ? r.left - GAP : side === "right" ? r.right + GAP : r.left + r.width / 2,
          y: side === "top" ? r.top - GAP : side === "bottom" ? r.bottom + GAP : r.top + r.height / 2,
        });
      }, performance.now() < warmUntil ? 0 : 140); // moving along a row of buttons is instant
    };
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>("[data-tip]") : null);
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const next = find(e.target);
      if (next === el) return;
      hide();
      if (next) show(next);
    };
    // The tip leans a little towards the pointer.
    const move = (e: PointerEvent) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      x.set((e.clientX - r.left - r.width / 2) * PULL); y.set((e.clientY - r.top - r.height / 2) * PULL);
    };
    const focus = (e: FocusEvent) => { const next = find(e.target); if (next?.matches(":focus-visible")) { hide(); show(next); } };
    const key = (e: KeyboardEvent) => { if (e.key !== "Tab") hide(); };
    addEventListener("pointerover", over);
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", hide, true);
    addEventListener("focusin", focus);
    addEventListener("focusout", hide);
    addEventListener("keydown", key, true);
    addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerover", over); removeEventListener("pointermove", move); removeEventListener("pointerdown", hide, true);
      removeEventListener("focusin", focus); removeEventListener("focusout", hide); removeEventListener("keydown", key, true); removeEventListener("scroll", hide, true);
    };
  }, [x, y]);

  if (!shown) return null;
  const { side } = shown;
  // Buttons near the window's edge keep their tip on screen.
  const half = 130;
  const left = side === "top" || side === "bottom" ? Math.min(innerWidth - 8, Math.max(8, shown.x)) : shown.x;
  const anchor = side === "left" ? "-translate-x-full -translate-y-1/2" : side === "right" ? "-translate-y-1/2"
    : `${left > innerWidth - half ? "-translate-x-[calc(100%-14px)]" : left < half ? "-translate-x-[14px]" : "-translate-x-1/2"} ${side === "top" ? "-translate-y-full" : ""}`;
  return (
    <motion.div ref={box} aria-hidden style={{ left, top: shown.y, x, y }} className="pointer-events-none fixed z-[60]">
      <div key={shown.text} className={`hud animate-tip flex w-max max-w-[260px] items-center gap-2 rounded-md px-2 py-1 text-xs ${anchor}`}>{shown.text}{shown.keys.length > 0 && <Kbd keys={shown.keys} />}</div>
    </motion.div>
  );
}
