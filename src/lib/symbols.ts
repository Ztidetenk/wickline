import type { Timeframe } from "./types";

export type Market = "crypto" | "india" | "us";

/**
 * Ids: crypto uses Binance's own pair name ("BTCUSDT"). Stocks carry a prefix: "NSE:RELIANCE", "BSE:SENSEX", "US:NVDA".
 */
export interface SymbolInfo {
  id: string;
  name: string;
  glyph: string;
  color: string;
  precision: number;
  /** Anchor price for the simulated feed. Only crypto can be simulated. */
  anchor?: number;
}

export const SYMBOLS: (SymbolInfo & { anchor: number })[] = [
  { id: "BTCUSDT", name: "Bitcoin", glyph: "₿", color: "#F7931A", precision: 2, anchor: 49777 },
  { id: "ETHUSDT", name: "Ethereum", glyph: "Ξ", color: "#7B8CDE", precision: 2, anchor: 2140 },
  { id: "SOLUSDT", name: "Solana", glyph: "S", color: "#2BC79A", precision: 2, anchor: 96 },
  { id: "BNBUSDT", name: "BNB", glyph: "B", color: "#E5B50C", precision: 2, anchor: 520 },
  { id: "XRPUSDT", name: "XRP", glyph: "X", color: "#7D8899", precision: 4, anchor: 1.12 },
  { id: "DOGEUSDT", name: "Dogecoin", glyph: "Ð", color: "#BFA23F", precision: 5, anchor: 0.094 },
  { id: "LINKUSDT", name: "Chainlink", glyph: "⬡", color: "#3D6BE0", precision: 3, anchor: 11.4 },
  { id: "AVAXUSDT", name: "Avalanche", glyph: "A", color: "#D9484A", precision: 3, anchor: 13.8 },
];

export const marketOf = (id: string): Market => (/^(NSE|BSE):/.test(id) ? "india" : id.startsWith("US:") ? "us" : "crypto");
/** The name people use: "NSE:RELIANCE" is RELIANCE. */
export const ticker = (id: string) => id.slice(id.indexOf(":") + 1);
export const exchangeOf = (id: string) => (marketOf(id) === "india" ? id.slice(0, 3) : marketOf(id) === "us" ? "US stock contract, Binance" : "BINANCE");

const COLORS = ["#6FA8DC", "#5BC0A5", "#E0A458", "#C58BD9", "#E07A7A", "#8FBF5F", "#D98FB0", "#7FB7BE"];
export function stock(id: string, name = ticker(id), precision = 2): SymbolInfo {
  const t = ticker(id);
  return { id, name, precision, glyph: t[0] ?? "?", color: COLORS[[...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length] };
}

export const INDIA: SymbolInfo[] = ([
  ["NSE:NIFTY", "Nifty 50 index"], ["BSE:SENSEX", "BSE Sensex index"], ["NSE:BANKNIFTY", "Nifty Bank index"],
  ["NSE:RELIANCE", "Reliance Industries"], ["NSE:TCS", "Tata Consultancy Services"], ["NSE:HDFCBANK", "HDFC Bank"],
  ["NSE:ICICIBANK", "ICICI Bank"], ["NSE:INFY", "Infosys"], ["NSE:SBIN", "State Bank of India"],
  ["NSE:BHARTIARTL", "Bharti Airtel"], ["NSE:ITC", "ITC"], ["NSE:LT", "Larsen & Toubro"],
] as const).map(([id, name]) => stock(id, name));

export const US: SymbolInfo[] = ([
  ["US:NVDA", "NVIDIA"], ["US:TSLA", "Tesla"], ["US:AAPL", "Apple"], ["US:MSFT", "Microsoft"], ["US:AMZN", "Amazon"],
  ["US:GOOGL", "Alphabet (Google)"], ["US:META", "Meta"], ["US:AMD", "AMD"], ["US:SPY", "S&P 500 ETF"], ["US:QQQ", "Nasdaq 100 ETF"],
] as const).map(([id, name]) => stock(id, name));

export const SECTIONS: { market: Market; label: string; symbols: SymbolInfo[] }[] = [
  { market: "india", label: "India", symbols: INDIA },
  { market: "us", label: "US stocks", symbols: US },
  { market: "crypto", label: "Crypto", symbols: SYMBOLS },
];

const known = new Map<string, SymbolInfo>(SECTIONS.flatMap((s) => s.symbols).map((s) => [s.id, s]));
/** Remembers a symbol found by search, so its name and price format are available everywhere. */
export const remember = (s: SymbolInfo) => { if (!known.has(s.id)) known.set(s.id, s); };
export const symbolInfo = (id: string): SymbolInfo => known.get(id) ?? stock(id);

export const TIMEFRAMES: Timeframe[] = ["15m", "1h", "4h", "1D", "1W"];

export const TF_SECONDS: Record<Timeframe, number> = {
  "15m": 900, "1h": 3600, "4h": 14400, "1D": 86400, "1W": 604800,
};

export const TF_BINANCE: Record<Timeframe, string> = {
  "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d", "1W": "1w",
};

/** Weekly bars open on Monday; the Unix epoch was a Thursday. */
const WEEK_OFFSET = 4 * 86400;
/** For markets that never close. Exchange sessions don't line up with this grid. */
export function barOpen(time: number, tf: Timeframe) {
  const s = TF_SECONDS[tf];
  const off = tf === "1W" ? WEEK_OFFSET : 0;
  return Math.floor((time - off) / s) * s + off;
}

/** NSE and BSE trade 09:15 to 15:30 in India, which is 03:45 to 10:00 UTC, all inside one UTC day. */
export const INDIA_OPEN = 13500;
export const INDIA_CLOSE = 36000;
/** When a bar ends. Indian bars also end when the exchange does. */
export function barClose(time: number, tf: Timeframe, id: string): number | null {
  if (marketOf(id) !== "india") return time + TF_SECONDS[tf];
  if (tf === "1W") return null;
  const close = Math.floor(time / 86400) * 86400 + INDIA_CLOSE;
  return tf === "1D" ? close : Math.min(time + TF_SECONDS[tf], close);
}

/** The Indian markets on the home page, for the owner only. See lib/access.ts. */
export const SHOWCASE = new Set(INDIA.slice(0, 10).map((s) => s.id));
