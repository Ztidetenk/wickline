export type Timeframe = "15m" | "1h" | "4h" | "1D" | "1W";

export interface Candle {
  /** Bar open time, UTC seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Direction = "bullish" | "bearish";

export interface FvgZone {
  id: string;
  kind: "fvg";
  direction: Direction;
  label: string;
  from: number;
  top: number;
  bottom: number;
}

export interface StructureBreak {
  id: string;
  kind: "structure";
  type: "BOS" | "MSS";
  direction: Direction;
  label: string;
  price: number;
  from: number;
  to: number;
}

export interface KeyLevel {
  id: string;
  kind: "level";
  label: "PDH" | "Midnight Open" | "Day Open" | "PDL";
  price: number;
  from: number;
}

export type Overlay = FvgZone | StructureBreak | KeyLevel;
/** Ember's layers: PDH and PDL, the open, gaps, breaks on this timeframe, and breaks on the next one up. */
export type OverlayGroup = "levels" | "open" | "fvg" | "structure" | "htf";

/** Trend and latest breaks on the next timeframe up. */
export interface HigherTimeframe { timeframe: Timeframe; trend: Direction | "ranging"; structure: StructureBreak[] }

export interface SmcResult {
  trend: Direction | "ranging";
  atr: number;
  levels: KeyLevel[];
  fvgs: FvgZone[];
  structure: StructureBreak[];
  /** Latest confirmed swing prices, used for invalidation. */
  swingHigh: number | null;
  swingLow: number | null;
}

export type Tool =
  | "cursor" | "trend" | "fib" | "brush" | "text" | "pattern" | "measure" | "zoom";

export interface Point { time: number; price: number }
export type DrawingType = "trend" | "fib" | "brush" | "text" | "pattern" | "measure";
export interface Drawing {
  id: string;
  type: DrawingType;
  points: Point[];
  text?: string;
}

export interface Position {
  symbol: string;
  side: "long" | "short";
  qty: number;
  entry: number;
  /** Prices that close the position on their own while Wickline is open. */
  stop?: number;
  target?: number;
}

export interface Fill {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  price: number;
  usd: number;
  time: number;
  /** Profit or loss this fill locked in, in dollars. */
  pnl?: number;
}

export interface PriceAlert { id: string; symbol: string; price: number }

export type ReplyMode = "Auto" | "Fast" | "Deep";

export type Block =
  | { kind: "text"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "levels"; items: { id: string; label: string; price: string; distance: string; tone: "bull" | "bear" | "neutral" }[] }
  | { kind: "list"; items: string[] }
  | { kind: "actions"; items: ("draw" | "clear")[] };

export interface Message {
  id: string;
  role: "user" | "ai";
  blocks: Block[];
  image?: string;
  /** Number of blocks revealed so far; undefined means all. */
  shown?: number;
  thinking?: string;
  /** Text is still arriving from the model. */
  streaming?: boolean;
  /** Which engine wrote this reply. */
  source?: "openrouter" | "nvidia" | "ollama" | "claude" | "own" | "rules";
  /** The model that wrote it, when one did. */
  model?: string;
}

export interface Chat {
  id: string;
  title: string;
  folder: string | null;
  messages: Message[];
  updatedAt: number;
}

export interface TraderProfile {
  style: "Scalping" | "Day trading" | "Swing trading";
  riskPct: number;
  detail: "Just the levels" | "Explain the reasoning";
  method?: "SMC / ICT" | "Price action" | "Indicators";
  session?: "India" | "London" | "New York" | "Any time";
}
