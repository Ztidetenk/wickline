import { marketOf } from "./symbols";
import type { OverlayGroup } from "./types";

export const layersFor = (symbol: string): { id: OverlayGroup; label: string; hint: string }[] => [
  { id: "fvg", label: "FVG", hint: "Fair value gaps" },
  { id: "structure", label: "BOS / MSS", hint: "Breaks of structure" },
  { id: "levels", label: "PDH / PDL", hint: "Previous day's range" },
  { id: "open", label: marketOf(symbol) === "india" ? "Day open" : "Midnight open", hint: marketOf(symbol) === "india" ? "First price today" : "00:00 New York" },
  { id: "htf", label: "Higher timeframe", hint: "Breaks one timeframe up" },
];
