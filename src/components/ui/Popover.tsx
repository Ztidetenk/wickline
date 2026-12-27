"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check } from "lucide-react";
import SquishSwitch from "../reactbits/SquishSwitch";

interface Props {
  trigger: (p: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  width?: number;
  label: string;
}

/** Portalled so scrolling toolbars never clip it. Flips up when there is no room below. */
export function Popover({ trigger, children, align = "start", width = 220, label }: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const close = () => {
    setOpen(false);
    anchor.current?.querySelector("button")?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const a = anchor.current!.firstElementChild!.getBoundingClientRect();
    const h = panel.current!.offsetHeight;
    const left = align === "end" ? a.right - width : a.left;
    const below = a.bottom + 6;
    const up = below + h > innerHeight - 8;
    setPos({
      up,
      left: Math.max(8, Math.min(innerWidth - width - 8, left)),
      top: up ? Math.max(8, a.top - h - 6) : below,
    });
  }, [open, align, width]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
      if (!items.length || (e.target as HTMLElement).matches("textarea, input[type=range]")) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    };
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key, true);
    return () => { removeEventListener("pointerdown", down, true); removeEventListener("keydown", key, true); };
  }, [open]);

  return (
    <span ref={anchor} className="contents">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {createPortal(<AnimatePresence>{open && (
        <motion.div key="panel" ref={panel} role="group" aria-label={label}
          initial={{ opacity: 0, scale: 0.92, y: pos?.up ? 8 : -8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.11 } }}
          className={`hud stagger fixed z-50 max-h-[70vh] overflow-y-auto rounded-xl p-1 ${open ? "" : "pointer-events-none"}`}
          style={{ width, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden", originX: align === "end" ? 1 : 0, originY: pos?.up ? 1 : 0 }}>
          {children(close)}
        </motion.div>)}</AnimatePresence>, document.body)}
    </span>
  );
}

export function MenuItem({ children, hint, icon, checked, onClick, disabled }: {
  children: ReactNode; hint?: ReactNode; icon?: ReactNode; checked?: boolean; onClick?: () => void; disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={checked}
      className="flat row flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-fg hover:bg-white/5 disabled:opacity-45 disabled:hover:bg-transparent">
      {icon && <span className="text-muted">{icon}</span>}
      <span className="min-w-0 flex-1">{children}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
      {checked !== undefined && <Check size={14} className={checked ? "text-fg" : "scale-0 -rotate-45 opacity-0"} />}
    </button>
  );
}
/** An on or off setting. The words switch it too. */
export function SwitchRow({ children, hint, checked, onChange }: { children: ReactNode; hint?: ReactNode; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="group/sw flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] transition-colors hover:bg-white/5">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer select-none transition-[translate] duration-300 group-hover/sw:translate-x-[3px]">{children}{hint && <span className="block text-[11px] text-muted">{hint}</span>}</label>
      <SquishSwitch id={id} checked={checked} onChange={onChange} ariaLabel={typeof children === "string" ? children : undefined} />
    </div>
  );
}
export const MenuLabel = ({ children }: { children: ReactNode }) => <p className="px-2 pb-1 pt-2 text-xs text-muted">{children}</p>;
export const MenuRule = () => <hr className="my-1 border-line" />;
