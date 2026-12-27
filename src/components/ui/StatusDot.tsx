import type { MarketState } from "@/lib/marketStatus";

const LOOK: Record<MarketState, string> = { live: "bg-bull animate-glow", closed: "bg-ember", waiting: "bg-muted animate-glow", offline: "bg-bear", simulated: "bg-muted", unknown: "bg-muted" };
export const StatusDot = ({ state }: { state: MarketState }) => <i key={state} aria-hidden className={`${LOOK[state].includes("animate") ? "" : "animate-pop"} size-1.5 shrink-0 rounded-full ${LOOK[state]}`} />;
