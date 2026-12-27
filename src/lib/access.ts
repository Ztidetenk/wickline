import { SECTIONS, marketOf, type Market } from "./symbols";

/**
 * What this visitor may open. Indian prices are licensed for the owner's own use, so other accounts don't see that market.
 * This only decides what is drawn. The routes under /api/stocks check the account themselves.
 */
let india = false;
export const allowIndia = (on: boolean) => { if (typeof window !== "undefined") india = on; };
export const canOpen = (id: string) => india || marketOf(id) !== "india";
export const sections = () => SECTIONS.filter((s) => india || s.market !== "india");
export const markets = (): Market[] => sections().map((s) => s.market);
/** Fills an empty search box. */
export const examples = () => (india ? "Reliance, Nifty, NVIDIA, Bitcoin…" : "NVIDIA, Tesla, Bitcoin, Ethereum…");
