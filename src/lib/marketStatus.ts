import type { FeedStatus } from "@/store/terminal";
import { INDIA_CLOSE, INDIA_OPEN, marketOf } from "./symbols";

export type MarketState = "live" | "closed" | "waiting" | "offline" | "simulated" | "unknown";
export const MARKET_TEXT: Record<MarketState, string> = {
  live: "Market live", closed: "Market closed", waiting: "Connecting", offline: "No prices", simulated: "Simulated prices", unknown: "Open this chart to check the market",
};

/** With `feed` it reports what the open chart is receiving. Without it, only what the clock alone can tell. */
export function marketState(symbol: string, feed?: FeedStatus): MarketState {
  if (feed) return feed === "live" || feed === "open" ? "live" : feed === "closed" ? "closed" : feed === "simulated" ? "simulated" : feed === "unavailable" ? "offline" : "waiting";
  if (marketOf(symbol) !== "india") return "live";
  const now = new Date();
  const sec = (now.getTime() / 1000) % 86400;
  const weekend = now.getUTCDay() === 0 || now.getUTCDay() === 6;
  // Inside trading hours it could still be a holiday, which the clock can't know.
  return weekend || sec < INDIA_OPEN || sec >= INDIA_CLOSE ? "closed" : "unknown";
}
