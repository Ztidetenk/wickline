import { z } from "zod";
import { INDICATOR_IDS } from "./indicators";
import type { Drawing } from "./types";

// Zod can write itself faster checks with new Function. The security policy forbids that, so it is told not to try.
z.config({ jitless: true });

/** The rules every symbol, order, price and saved setting has to pass. Shared by the browser and the server; holds no secrets. */
const NAME = "[A-Z0-9][A-Z0-9 ._&-]{0,39}"; // Real exchange symbols include M&M, BAJAJ-AUTO and NIFTY MIDCAP 50.
export const SymbolId = z.string().regex(new RegExp(`^(?:(?:NSE|BSE|US):)?${NAME}$`));
export const IndiaId = z.string().regex(new RegExp(`^(?:NSE|BSE):${NAME}$`));
export const TimeframeSchema = z.enum(["15m", "1h", "4h", "1D", "1W"]);

const positive = z.number().positive().max(1e15);
export const MIN_ORDER = 0.01;
export const MAX_ORDER = 1_000_000_000;
export const OrderSchema = z.object({ symbol: SymbolId, side: z.enum(["buy", "sell"]), usd: z.number().min(MIN_ORDER).max(MAX_ORDER), price: positive });

export const CandleSchema = z.object({ time: z.number().int().positive().max(1e11), open: positive, high: positive, low: positive, close: positive, volume: z.number().min(0) });
export const isCandle = (c: { time: number; open: number; high: number; low: number; close: number; volume: number }) =>
  c.time > 0 && c.low > 0 && c.volume >= 0 && c.high >= c.open && c.high >= c.close && c.low <= c.open && c.low <= c.close && Number.isFinite(c.high + c.volume);

/* ---------- what this browser remembers between visits ---------- */

/** Keeps the entries that are valid and drops the rest, so one damaged record can't stop the app from opening. */
const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.array(z.unknown()).transform((all) => all.flatMap((x) => { const r = item.safeParse(x); return r.success ? [r.data] : []; }).slice(-max));
const mapOf = <T extends z.ZodType>(item: T) =>
  z.record(z.string(), z.unknown()).transform((all) => Object.fromEntries(Object.entries(all).flatMap(([k, v]) => {
    const r = item.safeParse(v);
    return SymbolId.safeParse(k).success && r.success ? [[k, r.data]] : [];
  })) as Record<string, z.infer<T>>);

const id = z.string().min(1).max(60);
const short = z.string().max(120);
const text = z.string().max(20_000);
const time = z.number().min(-1e11).max(1e11);
const PositionSchema = z.object({ symbol: SymbolId, side: z.enum(["long", "short"]), qty: positive, entry: positive, stop: positive.optional().catch(undefined), target: positive.optional().catch(undefined) });
const FillSchema = z.object({ id, symbol: SymbolId, side: z.enum(["buy", "sell"]), price: positive, usd: z.number().min(0).max(1e15), time, pnl: z.number().optional().catch(undefined) });
const DrawingSchema: z.ZodType<Drawing> = z.object({
  id, type: z.enum(["trend", "fib", "brush", "text", "pattern", "measure"]),
  points: z.array(z.object({ time, price: z.number() })).min(1).max(5000), text: short.optional(),
});
const BlockSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text }), z.object({ kind: z.literal("heading"), text }), z.object({ kind: z.literal("list"), items: z.array(text).max(200) }),
  z.object({ kind: z.literal("levels"), items: z.array(z.object({ id, label: short, price: short, distance: short, tone: z.enum(["bull", "bear", "neutral"]) })).max(40) }),
  z.object({ kind: z.literal("actions"), items: z.array(z.enum(["draw", "clear"])).max(4) }),
]);
const MessageSchema = z.object({
  id, role: z.enum(["user", "ai"]), blocks: z.array(BlockSchema).max(400), source: z.enum(["openrouter", "nvidia", "ollama", "claude", "own", "rules"]).optional().catch(undefined), model: short.optional().catch(undefined),
});
const ProfileSchema = z.object({
  style: z.enum(["Scalping", "Day trading", "Swing trading"]), riskPct: z.number().min(0.1).max(10), detail: z.enum(["Just the levels", "Explain the reasoning"]),
  method: z.enum(["SMC / ICT", "Price action", "Indicators"]).optional().catch(undefined), session: z.enum(["India", "London", "New York", "Any time"]).optional().catch(undefined),
});

export const SavedSchema = z.object({
  sidebarWidth: z.number().min(100).max(2000).nullable(),
  tabs: listOf(z.object({ id, symbol: SymbolId, timeframe: TimeframeSchema }), 40).refine((t) => t.length > 0),
  activeTab: id,
  forceSimulated: z.boolean(), showVolume: z.boolean(), indicators: listOf(z.enum(INDICATOR_IDS), 30).transform((l) => INDICATOR_IDS.filter((id) => l.includes(id))), showWatermark: z.boolean(), onboardingDismissed: z.boolean(),
  animations: z.boolean().nullable(), motionAsked: z.boolean(),
  added: listOf(z.object({ id: SymbolId, name: short, glyph: z.string().max(4), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/), precision: z.number().int().min(0).max(12), anchor: positive.optional() }), 20),
  usdInr: z.number().min(1).max(10_000).nullable(),
  savedDrawings: mapOf(listOf(DrawingSchema, 500)),
  cash: z.number().min(-1e12).max(1e15), orderUsd: z.number().min(MIN_ORDER).max(MAX_ORDER),
  positions: mapOf(PositionSchema), fills: listOf(FillSchema, 100),
  alerts: listOf(z.object({ id, symbol: SymbolId, price: positive }), 200),
  agents: z.object({ levels: z.boolean(), structure: z.boolean() }),
  chats: listOf(z.object({ id, title: short, folder: z.string().max(30).nullable(), messages: listOf(MessageSchema, 400), updatedAt: z.number() }), 300),
  folders: listOf(z.string().min(1).max(30), 60),
  mode: z.enum(["Auto", "Fast", "Deep"]), username: z.string().max(24), profile: ProfileSchema.nullable(),
  groups: z.object({ levels: z.boolean(), open: z.boolean(), fvg: z.boolean(), structure: z.boolean(), htf: z.boolean() }),
  layerOpacity: z.number().min(0.2).max(1),
  ticket: z.object({ side: z.enum(["left", "right"]), y: z.number().min(0).max(5000), folded: z.boolean() }),
});
export type Saved = z.infer<typeof SavedSchema>;

/** Checks each saved setting on its own. Anything damaged or tampered with falls back to its default. */
export function readSaved(raw: unknown): Partial<Saved> {
  if (typeof raw !== "object" || raw === null) return {};
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(SavedSchema.shape)) {
    if (!Object.hasOwn(raw, key)) continue;
    const r = (schema as z.ZodType).safeParse((raw as Record<string, unknown>)[key]);
    if (r.success) out[key] = r.data;
  }
  return out as Partial<Saved>;
}
