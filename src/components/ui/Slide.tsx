"use client";
import type { CSSProperties, ReactNode } from "react";
import { motion, useIsPresent } from "motion/react";

/**
 * A side panel that slides in and out. The chart is resized once, at the start, instead of on every frame: a panel on its way out
 * lifts off the layout and leaves over the top of the chart.
 */
export function Slide({ from, className = "", style, children }: { from: "left" | "right"; className?: string; style?: CSSProperties; children: ReactNode }) {
  const here = useIsPresent();
  const away = { opacity: 0, x: from === "left" ? -36 : 36 };
  return (
    <motion.div initial={away} animate={{ opacity: 1, x: 0 }} exit={{ ...away, transition: { duration: 0.16, ease: "easeIn" } }} inert={!here} style={style}
      className={`${className} ${here ? "" : `!absolute inset-y-0 z-10 ${from === "left" ? "left-0" : "right-0 md:right-[54px]"}`}`}>{children}</motion.div>
  );
}
