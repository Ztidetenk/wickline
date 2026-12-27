import { create } from "zustand";
import type { Book } from "./market";

/** Fast-changing readouts, kept out of the main store so they never make the chart redraw. */
export const useLive = create<{ book: Book | null; latency: number | null }>()(() => ({ book: null, latency: null }));
