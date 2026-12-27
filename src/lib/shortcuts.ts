import type { Tool } from "./types";

/** "Mod" is Ctrl on Windows and Linux, and Command on a Mac. */
export type Keys = readonly string[];

export const KEYS = {
  palette: ["Mod", "K"], sidebar: ["Mod", "\\"], undo: ["Mod", "Z"], commands: ["/"], replay: ["Space"],
  ember: ["Alt", "A"], magnet: ["Alt", "G"], lock: ["Alt", "L"], hide: ["Alt", "H"], erase: ["Delete"],
  watchlist: ["Alt", "1"], alerts: ["Alt", "2"], objects: ["Alt", "3"],
} as const satisfies Record<string, Keys>;

/** Also delete the drawings, for anyone used to them or without a Delete key. */
export const ALSO_ERASE: readonly Keys[] = [["Alt", "Backspace"], ["Alt", "Delete"]];

export const TOOL_KEYS: Record<Tool, Keys> = {
  cursor: ["Esc"], trend: ["Alt", "T"], fib: ["Alt", "R"], brush: ["Alt", "B"], text: ["Alt", "X"], pattern: ["Alt", "P"], measure: ["Alt", "M"], zoom: ["Alt", "Z"],
};

const mac = () => /Mac|iPhone|iPad/.test(navigator.platform);
export const keyName = (k: string) => (k === "Mod" ? (mac() ? "⌘" : "Ctrl") : k === "Alt" ? (mac() ? "⌥" : "Alt") : k === "Delete" ? "Del" : k);
/** The form screen readers expect in aria-keyshortcuts. */
export const ariaKeys = (keys: Keys) => keys.map((k) => (k === "Mod" ? (mac() ? "Meta" : "Control") : k === "Esc" ? "Escape" : k)).join("+");

export function pressed(e: KeyboardEvent, keys: Keys) {
  const key = keys[keys.length - 1];
  const mod = keys.includes("Mod");
  if ((e.ctrlKey || e.metaKey) !== mod || e.altKey !== keys.includes("Alt")) return false;
  // Option changes the character typed on a Mac, so letters are matched by the key's position.
  return e.code === `Key${key}` || e.code === `Digit${key}` || e.key.toLowerCase() === key.toLowerCase() || (key === "Esc" && e.key === "Escape") || (key === "Space" && e.code === "Space");
}
