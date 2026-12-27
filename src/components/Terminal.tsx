"use client";
import { useEffect, useRef } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { canOpen } from "@/lib/access";
import { SPRING, useStill } from "@/lib/motion";
import { useFeed } from "@/lib/useFeed";
import { activeTab, useTerminal } from "@/store/terminal";
import { ChartCanvas } from "./chart/ChartCanvas";
import { DrawingRail } from "./chart/DrawingRail";
import { EmberLayers, ReplayBar, UnsavedNotice } from "./chart/Floating";
import { Footer } from "./chart/Footer";
import { RightRail } from "./chart/RightRail";
import { Ticket } from "./chart/Ticket";
import { Toolbar } from "./chart/Toolbar";
import { Dialogs } from "./Dialogs";
import { ErrorBoundary } from "./ErrorBoundary";
import { Header } from "./Header";
import SwipeToast from "./reactbits/SwipeToast";
import { Shortcuts } from "./Shortcuts";
import { Sidebar } from "./sidebar/Sidebar";
import { MotionNotice } from "./ui/MotionNotice";
import { Slide } from "./ui/Slide";
import { Tooltips } from "./ui/Tooltips";

const MIN = 300;
const MAX = 620;
const clamp = (w: number) => Math.round(Math.max(MIN, Math.min(MAX, innerWidth * 0.5, w)));

export default function Terminal() {
  const symbol = useTerminal((s) => activeTab(s).symbol);
  // Another account may have left a chart open here that this one can't see.
  useEffect(() => {
    if (canOpen(symbol)) return;
    const s = useTerminal.getState();
    const other = s.tabs.find((t) => canOpen(t.symbol));
    if (other) s.set({ activeTab: other.id }); else s.addTab("BTCUSDT");
  }, [symbol]);
  useFeed();
  const workspace = useRef<HTMLDivElement>(null);
  const still = useStill();
  const open = useTerminal((s) => s.sidebarOpen);
  const width = useTerminal((s) => s.sidebarWidth) ?? clamp(innerWidth * 0.25);

  useEffect(() => { void useTerminal.getState().checkAi(); }, []);

  // Phones start on the chart; the copilot opens over it.
  useEffect(() => { if (innerWidth < 768) useTerminal.setState({ sidebarOpen: false }); }, []);

  return (
    <MotionConfig reducedMotion={still ? "always" : "never"} transition={SPRING}>
    <div className="flex h-dvh flex-col">
      <Header />
      <div className="relative flex min-h-0 flex-1">
        <AnimatePresence initial={false}>
          {open && <Slide key="ember" from="left" className="flex shrink-0 max-md:absolute max-md:inset-0 max-md:z-30 max-md:!w-full" style={{ width }}><ErrorBoundary name="Ember"><Sidebar /></ErrorBoundary></Slide>}
        </AnimatePresence>
        {open && <Resizer width={width} />}
        <main ref={workspace} className="flex min-w-0 flex-1 flex-col bg-app">
          <Toolbar workspace={workspace} />
          <div className="relative flex min-h-0 flex-1">
            <DrawingRail />
            <ErrorBoundary name="The chart">
            <ChartCanvas>
              <ErrorBoundary name="Paper trading" className="hud pointer-events-auto absolute left-3 top-[66px] w-[300px] rounded-xl"><Ticket /></ErrorBoundary>
              {/* Top right when there is room beside the legend, below it on narrow charts, and at the bottom on phones. */}
              <div className="absolute right-[90px] top-2.5 z-10 flex flex-col items-end gap-2 @max-[760px]:top-[66px] @max-[560px]:bottom-[96px] @max-[560px]:left-3 @max-[560px]:right-auto @max-[560px]:top-auto @max-[560px]:items-start">
                <EmberLayers />
              </div>
              <div className="absolute bottom-12 left-3 right-[90px] z-20 flex flex-col items-center gap-2">
                <UnsavedNotice />
                <ReplayBar />
              </div>
            </ChartCanvas>
            </ErrorBoundary>
            <RightRail />
          </div>
          <Footer />
        </main>
      </div>
      <ErrorBoundary name="This window" className="fixed inset-x-0 top-24 z-50 mx-auto w-96 max-w-full"><Dialogs /></ErrorBoundary>
      <Toaster />
      <Tooltips />
      <Shortcuts />
    </div>
    </MotionConfig>
  );
}

function Resizer({ width }: { width: number }) {
  const setWidth = (w: number) => useTerminal.setState({ sidebarWidth: clamp(w) });
  return (
    <div role="separator" aria-label="Resize sidebar" aria-orientation="vertical" aria-valuenow={width} aria-valuemin={MIN} aria-valuemax={MAX} tabIndex={0}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(e.clientX); }}
      onDoubleClick={() => useTerminal.setState({ sidebarWidth: null })}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") setWidth(width - 16); if (e.key === "ArrowRight") setWidth(width + 16); }}
      className="relative z-30 w-px shrink-0 cursor-col-resize touch-none bg-line transition-[background-color,box-shadow] duration-200 hover:shadow-[0_0_0_1px_rgb(230_232_236/0.35)] after:absolute after:inset-y-0 after:-inset-x-1.5 hover:bg-fg/60 active:bg-fg/60 max-md:hidden" />
  );
}


const TONE = { bull: "bg-bull", bear: "bg-bear", info: "bg-fg" };

function Toaster() {
  const toasts = useTerminal((s) => s.toasts);
  const dismiss = useTerminal((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed bottom-12 right-16 z-40 flex w-[340px] max-w-[calc(100vw-72px)] flex-col">
      <MotionNotice />
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <SwipeToast inline closeButton title={<span className="text-pretty font-normal">{t.text}</span>} width={340} duration={5000} onClose={() => dismiss(t.id)}
            icon={<i className={`block size-1.5 rounded-full ${TONE[t.tone]}`} />} fuseColor={t.tone === "bull" ? "#00D084" : t.tone === "bear" ? "#F23645" : "#E6E8EC"} />
        </div>
      ))}
    </div>
  );
}
