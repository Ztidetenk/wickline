import { z } from "zod";

/** The contract between the browser and /api/ember. Safe to import from either side; holds no secrets. */
export const GroupSchema = z.enum(["levels", "fvg", "structure", "htf"]);

export const EmberRequestSchema = z.object({
  mode: z.enum(["Auto", "Fast", "Deep"]),
  /** Snapshot of the open chart, computed in the browser. */
  chart: z.string().max(60_000),
  trader: z.string().max(2_000),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1).max(12_000) })).min(1).max(40),
  /** JPEG data for the newest message, base64 without the data: prefix. "/9j/" is how every JPEG begins, whatever a file is called. */
  image: z.string().max(7_000_000).regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/).optional(),
});
export type EmberRequest = z.infer<typeof EmberRequestSchema>;

export type AiState =
  | "checking" | "connected" | "unreachable"
  | "missing" | "rejected" | "no_access" // keys
  | "offline" | "no_model" | "used_up";
export interface AiStatus {
  engine: "openrouter" | "nvidia" | "ollama" | "claude" | "own"; /** The service behind a visitor's own key. */ provider?: string; state: AiState; model: string; vision: boolean;
  /** Free requests left today, and the daily allowance, when the service reports them. */
  left?: number; limit?: number;
}

/** "google/gemma-4-31b-it:free" reads as "gemma-4-31b-it". */
export const modelName = (id: string) => (id.startsWith("claude") ? "Claude" : id.replace(/^.*\//, "").replace(/:free$/, ""));

/**
 * One JSON object per line in the response stream. The only thing a model can do to the chart is switch these named layers on or
 * off. Every price drawn is computed from the candles, so a model can't place a line, a label or any markup of its own.
 */
export const EmberEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), delta: z.string().max(100_000) }),
  z.object({ type: z.literal("overlays"), action: z.enum(["show", "hide"]), groups: z.array(GroupSchema).max(4) }),
  z.object({ type: z.literal("done"), model: z.string().max(200), truncated: z.boolean() }),
  z.object({ type: z.literal("error"), message: z.string().max(400) }),
]);
export type EmberEvent = z.infer<typeof EmberEventSchema>;
