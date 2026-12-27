"use client";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { motion, useIsPresent } from "motion/react";
import { IconButton } from "./IconButton";

export function Modal({ title, onClose, children, width = 440, bare = false, className = "" }: {
  title: string; onClose: () => void; children: ReactNode; width?: number; /** No title bar; the title is still read out. */ bare?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const here = useIsPresent();
  useEffect(() => { ref.current?.showModal(); ref.current?.querySelector<HTMLElement>("input, [aria-pressed=true]")?.focus(); }, []);
  useLayoutEffect(() => {
    if (here) return;
    // On its way out the window no longer holds the page: it gives back focus and clicks, and is only a picture while it fades.
    ref.current?.close();
    ref.current?.setAttribute("open", "");
  }, [here]);
  return (
    <>
      <motion.div aria-hidden className="pointer-events-none fixed inset-0 z-40 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} />
      <motion.dialog ref={ref} aria-label={title} inert={!here} onCancel={(e) => { e.preventDefault(); onClose(); }} onClose={() => { if (here) onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}
        initial={{ opacity: 0, y: 22, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.96, transition: { duration: 0.14, ease: "easeIn" } }}
        className={`hud fixed inset-0 z-50 m-auto h-fit max-h-[80dvh] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl p-0 text-fg ${className}`} style={{ width }}>
        <div className="flex max-h-[80dvh] flex-col">
          {!bare && (
            <header className="flex items-center justify-between border-b border-line py-2 pl-4 pr-2">
              <h2 className="text-sm font-semibold">{title}</h2>
              <IconButton label="Close" data-tip={undefined} onClick={onClose}><X size={16} /></IconButton>
            </header>
          )}
          <div className={`min-h-0 overflow-y-auto ${bare ? "" : "stagger"}`}>{children}</div>
        </div>
      </motion.dialog>
    </>
  );
}
