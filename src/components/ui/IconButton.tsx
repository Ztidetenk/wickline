import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ariaKeys, type Keys } from "@/lib/shortcuts";
import { tip } from "./Tooltips";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; keys?: Keys; side?: "top" | "bottom" | "left" | "right"; children: ReactNode };

export function IconButton({ label, active, keys, side = "bottom", className = "", children, ...rest }: Props) {
  return (
    <button type="button" aria-label={label} aria-pressed={active} aria-keyshortcuts={keys && ariaKeys(keys)} {...tip(label, keys, side)}
      className={`relative grid size-7 shrink-0 place-items-center rounded-md disabled:opacity-40 ${
        active ? "bg-white/10 text-fg" : "text-muted hover:bg-white/5 hover:text-fg"} ${className}`} {...rest}>
      {children}
    </button>
  );
}
