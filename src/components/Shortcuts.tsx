"use client";
import { useEffect } from "react";
import { composerHandle } from "@/lib/chartHandle";
import { ALSO_ERASE, KEYS, TOOL_KEYS, pressed } from "@/lib/shortcuts";
import type { Tool } from "@/lib/types";
import { useTerminal, type RightPanel } from "@/store/terminal";

export const focusComposer = (text?: string) => {
  useTerminal.setState({ sidebarOpen: true, chatTab: "chat" });
  // The sidebar may only now be opening.
  requestAnimationFrame(() => requestAnimationFrame(() => composerHandle.focus?.(text)));
};
export const togglePanel = (id: Exclude<RightPanel, null>) => useTerminal.setState((s) => ({ rightPanel: s.rightPanel === id ? null : id }));
export const toggleReplay = () => {
  const s = useTerminal.getState();
  if (s.replay) s.set({ replay: { ...s.replay, playing: !s.replay.playing } }); else s.startReplay();
};

/** Puts Ember's drawings on the chart, or takes them off again. The trader's own drawings are left alone. */
export const toggleEmber = () => {
  const { overlaysOn, showOverlays } = useTerminal.getState();
  showOverlays(!overlaysOn);
};

/** Every keyboard shortcut in the app, in one place. */
export function Shortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useTerminal.getState();
      const el = e.target as HTMLElement;
      const run = (fn: () => void) => { e.preventDefault(); fn(); };
      if (pressed(e, KEYS.palette) && (s.dialog === null || s.dialog === "palette")) return run(() => s.set({ dialog: s.dialog ? null : "palette" }));
      if (s.dialog) return;
      if (pressed(e, KEYS.sidebar)) return run(() => s.set({ sidebarOpen: !s.sidebarOpen }));
      if (e.key === "Escape" && s.tool !== "cursor") return s.set({ tool: "cursor" });
      if (el.closest("input, textarea, [contenteditable]")) return;
      if (pressed(e, KEYS.undo)) return run(s.undoDrawing);
      if (pressed(e, KEYS.commands)) return run(() => focusComposer("/"));
      // Space already presses whichever button has the focus.
      if (pressed(e, KEYS.replay) && !el.closest("button, a, [role=listbox], [tabindex='0']")) return run(toggleReplay);
      if (pressed(e, KEYS.ember)) return run(toggleEmber);
      if (pressed(e, KEYS.magnet)) return run(() => s.set({ magnet: !s.magnet }));
      if (pressed(e, KEYS.lock)) return run(() => s.set({ locked: !s.locked }));
      if (pressed(e, KEYS.hide)) return run(() => s.set({ hideDrawings: !s.hideDrawings }));
      // In a list, Delete removes the chosen row instead.
      if ((pressed(e, KEYS.erase) && !el.closest("[role=listbox]")) || ALSO_ERASE.some((k) => pressed(e, k))) return run(s.clearDrawings);
      for (const id of ["watchlist", "alerts", "objects"] as const) if (pressed(e, KEYS[id])) return run(() => togglePanel(id));
      for (const [tool, keys] of Object.entries(TOOL_KEYS) as [Tool, readonly string[]][])
        if (tool !== "cursor" && pressed(e, keys)) return run(() => s.set({ tool: s.tool === tool ? "cursor" : tool, hideDrawings: false }));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return null;
}
