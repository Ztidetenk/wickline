import { INDICATOR_IDS, indicatorsFor, type IndicatorId } from "./indicators";
import type { Block, Candle, HigherTimeframe, OverlayGroup, ReplyMode, SmcResult, Timeframe, TraderProfile } from "./types";
import { formatNumber, formatPct, formatPrice, formatUsd } from "./format";
import { marketOf, symbolInfo, ticker } from "./symbols";
import { isoBar, zoneOf } from "./time";

/**
 * The rule-based side of Ember. It answers when no model is connected, and it computes the levels
 * and chart snapshot that a model's answers are grounded in.
 */
export interface ChartContext {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  /** What the trader has switched on. */
  indicators: IndicatorId[];
  smc: SmcResult;
  htf?: HigherTimeframe | null;
  profile: TraderProfile | null;
  mode: ReplyMode;
  equity: number;
  simulated: boolean;
  /** The exchange has finished trading, so the last bar is complete. */
  closed?: boolean;
}

export type Intent = "overview" | "trend" | "levels" | "fvg" | "structure" | "risk" | "draw" | "clear" | "setup" | "plan" | "htf" | "liquidity" | "unknown";

export const COMMANDS: { cmd: string; hint: string; prompt: string }[] = [
  { cmd: "/chart", hint: "Trend, structure and key levels", prompt: "Look at my chart and tell me the trend, the key levels and what would change your mind." },
  { cmd: "/liquidity", hint: "Where stops rest, and open gaps", prompt: "Map the liquidity and the open fair value gaps." },
  { cmd: "/htf", hint: "Bias one timeframe up", prompt: "Mark the higher timeframe structure and tell me its bias." },
  { cmd: "/plan", hint: "Bias, levels, invalidation and size", prompt: "Build a trade plan from this chart: bias, key levels, invalidation and position size. The decision stays mine." },
  { cmd: "/levels", hint: "PDH, PDL and the open", prompt: "Show me the key levels." },
  { cmd: "/fvg", hint: "Nearest open fair value gaps", prompt: "Where are the open fair value gaps?" },
  { cmd: "/structure", hint: "Latest BOS and MSS", prompt: "Walk me through the latest BOS and MSS." },
  { cmd: "/risk", hint: "Position size for a stop at structure", prompt: "What position size fits my risk if my stop goes at structure?" },
  { cmd: "/draw", hint: "Draw everything on the chart", prompt: "Draw your levels on the chart." },
  { cmd: "/clear", hint: "Remove Ember's drawings", prompt: "Clear your drawings." },
];

export function detectIntent(text: string): Intent {
  const t = text.toLowerCase();
  if (/\b(clear|remove|hide|erase)\b/.test(t)) return "clear";
  if (/\btrad(e|ing) plan\b/.test(t)) return "plan";
  if (/\bhtf\b|higher[- ]time ?frame/.test(t)) return "htf";
  if (/\bliquidity\b/.test(t)) return "liquidity";
  if (/\b(risk|position size|sizing|how much|stop[- ]?loss)\b/.test(t)) return "risk";
  if (/look at|my chart|analy[sz]e|analysis|overview|\bchart and\b/.test(t)) return "overview";
  if (/\b(draw|plot|mark)\b/.test(t)) return "draw";
  if (/fvg|fair value|\bgaps?\b|imbalance/.test(t)) return "fvg";
  if (/\bbos\b|\bmss\b|structure|\bbreak/.test(t)) return "structure";
  if (/level|pdh|pdl|midnight|day open|support|resistance/.test(t)) return "levels";
  if (/\b(buy|sell|long|short|entry|trade|setup)\b/.test(t)) return "setup";
  if (/trend|bias|direction|bullish|bearish/.test(t)) return "trend";
  return "unknown";
}

type LevelItem = Extract<Block, { kind: "levels" }>["items"][number];

export function levelItems(ctx: ChartContext, groups: Partial<Record<OverlayGroup, boolean>>): LevelItem[] {
  const price = ctx.candles[ctx.candles.length - 1].close;
  const p = (n: number) => formatPrice(n, ctx.symbol);
  const dist = (n: number) => formatPct((n / price - 1) * 100);
  const rows: (LevelItem & { at: number })[] = [];
  for (const l of ctx.smc.levels) if (l.id === "MNO" ? groups.open : groups.levels)
    rows.push({ id: l.id, label: l.label, price: p(l.price), distance: dist(l.price), tone: "neutral", at: l.price });
  if (groups.fvg) for (const z of ctx.smc.fvgs) {
    const near = z.direction === "bearish" ? z.bottom : z.top;
    rows.push({ id: z.id, label: z.label, price: `${p(z.bottom)} – ${p(z.top)}`, distance: dist(near), tone: z.direction === "bearish" ? "bear" : "bull", at: near });
  }
  for (const s of [...(groups.structure ? ctx.smc.structure : []), ...(groups.htf ? ctx.htf?.structure ?? [] : [])])
    rows.push({ id: s.id, label: `${s.label} ${s.direction === "bullish" ? "↑" : "↓"}`, price: p(s.price), distance: dist(s.price), tone: s.direction === "bullish" ? "bull" : "bear", at: s.price });
  return rows.sort((a, b) => b.at - a.at).map(({ at: _at, ...r }) => r);
}

function trendText(ctx: ChartContext) {
  const { smc, timeframe, candles } = ctx;
  const p = (n: number) => formatPrice(n, ctx.symbol);
  const symbol = ticker(ctx.symbol);
  const last = candles[candles.length - 1].close;
  const br = smc.structure[smc.structure.length - 1];
  if (smc.trend === "ranging" || !br) return `${symbol} has no confirmed break of structure on the ${timeframe} yet, so I read it as ranging. Price is ${p(last)}.`;
  const why = br.type === "MSS"
    ? `The last signal was a market structure shift through ${p(br.price)}, which flipped the previous trend`
    : `The last signal was a break of structure through ${p(br.price)}, in line with the existing trend`;
  return `${symbol} is ${smc.trend} on the ${timeframe}. ${why}. Price is ${p(last)}.`;
}

function rangeText(ctx: ChartContext) {
  const get = (id: string) => ctx.smc.levels.find((l) => l.id === id);
  const [h, l, m] = [get("PDH"), get("PDL"), get("MNO")];
  if (!h || !l) return "";
  const last = ctx.candles[ctx.candles.length - 1].close;
  const pos = ((last - l.price) / (h.price - l.price)) * 100;
  const day = marketOf(ctx.symbol) === "india" ? "the previous session's" : "yesterday's";
  const where = pos > 100 ? `above ${day} high, so PDH is now the level to hold`
    : pos < 0 ? `below ${day} low, so PDL is now overhead`
    : `${Math.round(pos)}% of the way up ${day} range`;
  const mid = m ? ` It is trading ${last >= m.price ? "above" : "below"} the ${m.label === "Day Open" ? "day's" : "midnight"} open.` : "";
  return `Price is ${where}.${mid}`;
}

function invalidation(ctx: ChartContext) {
  const { trend, swingHigh, swingLow } = ctx.smc;
  const lv = trend === "bullish" ? swingLow : swingHigh;
  if (trend === "ranging" || lv === null) return "";
  return `A ${ctx.timeframe} close ${trend === "bullish" ? "below" : "above"} ${formatPrice(lv, ctx.symbol)} would turn my read ${trend === "bullish" ? "bearish" : "bullish"}.`;
}

function htfText({ htf, smc, timeframe }: ChartContext) {
  if (!htf) return "";
  if (htf.trend === "ranging") return `The ${htf.timeframe} has no confirmed break of structure, so it reads as ranging.`;
  const agree = smc.trend === htf.trend ? `That agrees with the ${timeframe}.` : smc.trend === "ranging" ? `The ${timeframe} is ranging inside it.` : `The ${timeframe} is ${smc.trend}, so it is moving against the bigger trend.`;
  return `The ${htf.timeframe} is ${htf.trend}. ${agree}`;
}

function liquidityText(ctx: ChartContext) {
  const { levels, swingHigh, swingLow } = ctx.smc;
  const last = ctx.candles[ctx.candles.length - 1].close;
  const pools = [...levels.filter((l) => l.id !== "MNO").map((l) => ({ name: l.label as string, at: l.price })),
    ...(swingHigh === null ? [] : [{ name: "the last swing high", at: swingHigh }]), ...(swingLow === null ? [] : [{ name: "the last swing low", at: swingLow }])];
  const side = (up: boolean) => pools.filter((x) => (up ? x.at > last : x.at < last)).sort((a, b) => (up ? a.at - b.at : b.at - a.at)).map((x) => `${x.name} at ${formatPrice(x.at, ctx.symbol)}`).join(", then ");
  const [above, below] = [side(true), side(false)];
  return `Stops tend to rest just beyond obvious highs and lows. ${above ? `Above price: ${above}.` : "No marked high is left above price."} ${below ? `Below price: ${below}.` : "No marked low is left below price."}`;
}

function fvgText(ctx: ChartContext) {
  if (!ctx.smc.fvgs.length) return `There are no open fair value gaps in the ${formatNumber(ctx.candles.length, 0)} bars loaded.`;
  return ctx.smc.fvgs.map((z) => z.direction === "bearish"
    ? "The nearest open bearish gap is overhead. Price often reacts when it trades back into one."
    : "The nearest open bullish gap is below price and may act as support on a pullback.").join(" ");
}

function riskBlocks(ctx: ChartContext): Block[] {
  const last = ctx.candles[ctx.candles.length - 1].close;
  const { trend, swingHigh, swingLow, atr } = ctx.smc;
  const long = trend !== "bearish";
  const swing = long ? swingLow : swingHigh;
  const valid = swing !== null && (long ? swing < last : swing > last);
  const stop = valid ? swing! : long ? last - 1.5 * atr : last + 1.5 * atr;
  const riskPct = ctx.profile?.riskPct ?? 1;
  const cash = ctx.equity * (riskPct / 100);
  const distance = Math.abs(last - stop);
  const size = (cash / distance) * last;
  return [
    { kind: "text", text: `This is arithmetic on your paper account, not a recommendation. It assumes a ${long ? "long" : "short"} at the current price with the stop ${valid ? "at the last confirmed swing" : "1.5 ATR away, because price is already past the last swing"}.` },
    { kind: "list", items: [
      `Paper equity: ${formatUsd(ctx.equity)}`,
      `Risk per trade: ${riskPct}% = ${formatUsd(cash)}${ctx.profile ? "" : " (default; use Set up to change it)"}`,
      `Stop: ${formatPrice(stop, ctx.symbol)}, ${formatPct(((stop / last) - 1) * 100)} from price`,
      `Position size: ${formatUsd(size)}${size > ctx.equity ? `, more than your equity. Unlevered, the most you can open is ${formatUsd(ctx.equity)}` : ""}`,
    ] },
  ];
}

export function reply(text: string, ctx: ChartContext): { intent: Intent; blocks: Block[]; draw: "show" | "hide" | null } {
  const intent = detectIntent(text);
  const brief = ctx.mode === "Fast" || (ctx.mode === "Auto" && ctx.profile?.detail === "Just the levels");
  const all = { levels: true, open: true, fvg: true, structure: true };
  const blocks: Block[] = [];
  const say = (t: string) => { if (t) blocks.push({ kind: "text", text: t }); };
  const items = (g: Parameters<typeof levelItems>[1]) => {
    const rows = levelItems(ctx, g);
    if (rows.length) blocks.push({ kind: "levels", items: rows });
  };
  let draw: "show" | "hide" | null = null;

  switch (intent) {
    case "clear":
      draw = "hide";
      say("Cleared. Your own drawings are still there.");
      blocks.push({ kind: "actions", items: ["draw"] });
      return { intent, blocks, draw };
    case "draw":
      draw = "show";
      say("These are on your chart now. Hover a row to find it.");
      items(all);
      break;
    case "levels":
      draw = "show";
      say(rangeText(ctx) || "I need a full previous day of data for PDH and PDL, and it is not loaded here.");
      items({ levels: true, open: true });
      if (!brief) say(marketOf(ctx.symbol) === "india" ? "PDH and PDL are the previous trading session's high and low. Day Open is where the latest session opened."
        : "PDH and PDL are the previous UTC day's high and low. Midnight Open is the 00:00 New York price.");
      break;
    case "fvg":
      draw = "show";
      say(fvgText(ctx));
      items({ fvg: true });
      if (!brief && ctx.smc.fvgs.length) say("Zones shrink as price trades into them. I drop them once they are filled.");
      break;
    case "structure":
    case "trend":
      draw = "show";
      say(trendText(ctx));
      items({ structure: true });
      say(invalidation(ctx));
      break;
    case "htf":
      if (!ctx.htf) say(`There isn't enough history loaded to read a timeframe above the ${ctx.timeframe}.`);
      else {
        draw = "show";
        say(htfText(ctx));
        items({ htf: true });
      }
      break;
    case "liquidity":
      draw = "show";
      say(liquidityText(ctx));
      items({ levels: true, fvg: true });
      if (!brief) say(fvgText(ctx));
      break;
    case "plan":
      draw = "show";
      blocks.push({ kind: "heading", text: "Bias" });
      say(trendText(ctx));
      if (ctx.htf) say(htfText(ctx));
      blocks.push({ kind: "heading", text: "Levels" });
      items(all);
      blocks.push({ kind: "heading", text: "Invalidation" });
      say(invalidation(ctx) || "A close beyond either edge of the current range.");
      blocks.push({ kind: "heading", text: "Size" }, ...riskBlocks(ctx));
      say("Whether to take it is your call.");
      break;
    case "risk":
      blocks.push(...riskBlocks(ctx));
      return { intent, blocks, draw };
    case "setup":
      draw = "show";
      say("I can't tell you whether to take a trade. Here is what the chart shows, so you can decide.");
      say(trendText(ctx));
      items(all);
      say(invalidation(ctx));
      break;
    case "unknown":
      say("I can only read the chart that is open. Ask about trend, key levels, fair value gaps, structure or position size, or type / for commands.");
      say(trendText(ctx));
      return { intent, blocks, draw };
    case "overview":
      draw = "show";
      if (!brief) blocks.push({ kind: "heading", text: "Trend" });
      say(trendText(ctx));
      if (!brief) blocks.push({ kind: "heading", text: "Key levels" });
      if (!brief) say(rangeText(ctx));
      items(all);
      if (!brief) say(fvgText(ctx));
      if (!brief) blocks.push({ kind: "heading", text: "What would change my mind" });
      say(invalidation(ctx) || "A close beyond either edge of the current range.");
      if (ctx.mode === "Deep")
        say(`Average true range is ${formatPrice(ctx.smc.atr, ctx.symbol)} per ${ctx.timeframe} bar (${formatNumber((ctx.smc.atr / ctx.candles[ctx.candles.length - 1].close) * 100, 2)}%). Stops tighter than that sit inside normal noise.`);
      break;
  }
  if (ctx.simulated) say("The live feed is off, so these prices are simulated.");
  blocks.push({ kind: "actions", items: ["clear"] });
  return { intent, blocks, draw };
}

function source(ctx: ChartContext) {
  if (ctx.simulated) return "SIMULATED PRICES";
  const m = marketOf(ctx.symbol);
  return m === "india" ? `real ${ctx.symbol.slice(0, 3)} prices in Indian rupees` : m === "us" ? "real prices in US dollars for a Binance contract that follows this stock around the clock, not the exchange's own share price" : "real prices, Binance spot";
}

/** Plain-text snapshot of the chart, for pasting into another assistant. */
/** A trader who reads indicators gets the common ones described to Ember even when they are off the chart. */
const COMMON: IndicatorId[] = ["ema21", "ema50", "rsi", "macd"];
function readings(ctx: ChartContext) {
  const ids = INDICATOR_IDS.filter((id) => ctx.indicators.includes(id) || (ctx.profile?.method === "Indicators" && COMMON.includes(id)));
  return indicatorsFor(ids, ctx.candles, ctx.symbol, ctx.timeframe).flatMap((ind) => {
    const say = (v: number | null | undefined) => (v === null || v === undefined ? "not available" : ind.digits === undefined ? formatPrice(v, ctx.symbol) : v.toFixed(ind.digits));
    return `Indicator ${ind.name}: ${ind.lines.map((l) => `${ind.lines.length > 1 ? `${l.name} ` : ""}${say(l.values.at(-1))} (one bar earlier ${say(l.values.at(-2))})`).join(", ")}`;
  });
}

export function chartContext(ctx: ChartContext, bars = 40): string {
  const l = ctx.candles[ctx.candles.length - 1];
  const p = (n: number) => formatPrice(n, ctx.symbol);
  return [
    `${ticker(ctx.symbol)} (${symbolInfo(ctx.symbol).name}) ${ctx.timeframe} (${source(ctx)}), last bar opened ${isoBar(l.time, ctx.symbol, ctx.timeframe)}`,
    `Last bar: O ${p(l.open)} H ${p(l.high)} L ${p(l.low)} C ${p(l.close)}`,
    `Trend by structure: ${ctx.smc.trend}. ATR(14): ${p(ctx.smc.atr)}`,
    ctx.htf ? `Trend one timeframe up (${ctx.htf.timeframe}): ${ctx.htf.trend}` : "",
    ...readings(ctx),
    ...levelItems(ctx, { levels: true, open: true, fvg: true, structure: true, htf: true }).map((r) => `- ${r.label}: ${r.price} (${r.distance})`),
    "",
    `Last ${Math.min(bars, ctx.candles.length)} bars (${zoneOf(ctx.symbol).label} time, open, high, low, close, volume), the final one ${ctx.closed ? "complete, because the market is closed" : "still forming"}:`,
    ...ctx.candles.slice(-bars).map((c) => [isoBar(c.time, ctx.symbol, ctx.timeframe), c.open, c.high, c.low, c.close, c.volume.toFixed(2)].join(", ")),
  ].join("\n");
}


/** One sentence on where the chart stands, for the top of the sidebar. */
export function statusLine({ smc, htf, candles, symbol, timeframe }: ChartContext) {
  const last = candles[candles.length - 1].close;
  const near = [...smc.levels].sort((a, b) => Math.abs(a.price - last) - Math.abs(b.price - last))[0];
  const trend = smc.trend === "ranging" ? `Ranging on the ${timeframe}` : `${smc.trend === "bullish" ? "Bullish" : "Bearish"} on the ${timeframe}`;
  const above = !htf ? "" : htf.trend === smc.trend ? `, and the ${htf.timeframe} agrees` : `, while the ${htf.timeframe} is ${htf.trend}`;
  const gap = near ? Math.abs(last / near.price - 1) * 100 : 0;
  return `${trend}${above}.${near ? ` Price is ${gap < 0.005 ? "at" : `${gap.toFixed(2)}% ${last > near.price ? "above" : "below"}`} ${near.label === "PDH" || near.label === "PDL" ? near.label : `the ${near.label.toLowerCase()}`}, ${formatPrice(near.price, symbol)}.` : ""}`;
}
