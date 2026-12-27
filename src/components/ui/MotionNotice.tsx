"use client";
import { AnimatePresence, motion } from "motion/react";
import { systemStill } from "@/lib/motion";
import { useTerminal } from "@/store/terminal";

/** Shown once when the computer asks apps to keep still, so nobody takes a still Wickline for a broken one. */
export function MotionNotice() {
  const ask = useTerminal((s) => s.animations === null && !s.motionAsked) && systemStill();
  const { set } = useTerminal.getState();
  return (
    <AnimatePresence>{ask && (
    <motion.div initial={{ opacity: 0, y: 24, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 40 }} className="hud pointer-events-auto rounded-xl p-3">
      <p className="font-medium">Animations are off</p>
      <p className="mt-0.5 text-pretty text-xs leading-[1.5] text-muted">Your computer is set to show no animations, so Wickline keeps still. You can turn them on for Wickline only.</p>
      <div className="mt-2.5 flex gap-2">
        <button type="button" onClick={() => set({ animations: true, motionAsked: true })} className="h-7 rounded-md bg-fg px-3 text-xs font-medium text-app hover:bg-white">Turn on</button>
        <button type="button" onClick={() => set({ motionAsked: true })} className="h-7 rounded-md px-2.5 text-xs text-muted hover:bg-white/5 hover:text-fg">Keep off</button>
      </div>
    </motion.div>)}</AnimatePresence>
  );
}
