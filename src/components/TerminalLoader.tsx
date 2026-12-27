"use client";
import dynamic from "next/dynamic";
import { allowIndia } from "@/lib/access";
import { Logo } from "./ui/Logo";

/** The terminal is all live state, canvas and localStorage, so it renders in the browser only. */
const Terminal = dynamic(() => import("./Terminal"), {
  ssr: false,
  loading: () => <div className="grid h-dvh place-items-center"><Logo size={40} className="animate-glow" /></div>,
});

export function TerminalLoader({ india }: { india: boolean }) {
  allowIndia(india);
  return <Terminal />;
}
