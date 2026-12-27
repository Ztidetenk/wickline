import { useSyncExternalStore } from "react";

/** The one spring behind every sliding indicator, tooltip and panel. */
export const SPRING = { type: "spring", stiffness: 420, damping: 34 } as const;

const SYSTEM = "(prefers-reduced-motion: reduce)";
const listeners = new Set<() => void>();

/** Whether the computer asks apps to keep still. On Windows this is Settings > Accessibility > Visual effects > Animation effects. */
export const systemStill = () => matchMedia(SYSTEM).matches;

/** The choice made in Wickline's settings, or null to follow the computer. It is kept on <html>, where the stylesheet reads it too. */
export function applyMotion(choice: boolean | null) {
  const root = document.documentElement;
  const next = choice === null ? undefined : choice ? "on" : "off";
  if (root.dataset.motion === next) return;
  if (next) root.dataset.motion = next;
  else delete root.dataset.motion;
  listeners.forEach((l) => l());
}

/** True when nothing should move. */
export function isStill() {
  const choice = document.documentElement.dataset.motion;
  return choice ? choice === "off" : systemStill();
}

function subscribe(changed: () => void) {
  const query = matchMedia(SYSTEM);
  listeners.add(changed);
  query.addEventListener("change", changed);
  return () => { listeners.delete(changed); query.removeEventListener("change", changed); };
}
export const useStill = () => useSyncExternalStore(subscribe, isStill, () => false);
