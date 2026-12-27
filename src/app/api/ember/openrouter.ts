import { cleanKey } from "@/lib/providers";
import type { AiStatus, EmberRequest } from "@/lib/aiProtocol";
import { ChatError, chat } from "./chatCompletions";
import type { Send } from "./shared";

/**
 * Free cloud models through OpenRouter. Three things keep this free, even if the account holds credit:
 * only ":free" models are considered, each must be listed at zero price right now, and every request caps the price at zero.
 */
const BASE = process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1";
const PREFERRED = ["google/gemma-4-31b-it:free", "z-ai/glm-5.3:free", "nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-26b-a4b-it:free"];
/** Failed attempts also count towards the daily allowance, so don't work through the whole list. */
const MAX_ATTEMPTS = 3;
const EFFORT = { Fast: "low", Auto: "low", Deep: "medium" } as const;

interface Model { id: string; pricing: Record<string, string>; supported_parameters?: string[]; architecture?: { input_modalities?: string[] } }
interface Free { id: string; vision: boolean }
interface KeyInfo { free_model_daily_requests?: { used: number; limit: number; remaining: number } | null }

const headers = () => ({ Authorization: `Bearer ${cleanKey(process.env.OPENROUTER_API_KEY ?? "")}`, "Content-Type": "application/json" });

let cache: { at: number; models: Free[] } | null = null;

/** The models that cost nothing and can draw on the chart, best first. */
async function freeModels(): Promise<Free[]> {
  if (cache && Date.now() - cache.at < 3_600_000) return cache.models;
  const res = await fetch(`${BASE}/models`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new ChatError("OpenRouter's model list couldn't be loaded.");
  const { data } = (await res.json()) as { data: Model[] };
  const order = process.env.OPENROUTER_MODEL ? [process.env.OPENROUTER_MODEL, ...PREFERRED] : PREFERRED;
  const models = data
    .filter((m) => m.id.endsWith(":free") && Object.values(m.pricing).every((p) => Number(p) === 0) && m.supported_parameters?.includes("tools") && order.includes(m.id))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .map((m) => ({ id: m.id, vision: !!m.architecture?.input_modalities?.includes("image") }));
  cache = { at: Date.now(), models };
  return models;
}

const keyInfo = () => fetch(`${BASE}/key`, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(6000) });

export async function status(): Promise<AiStatus> {
  const is = (state: AiStatus["state"], more: Partial<AiStatus> = {}): AiStatus => ({ engine: "openrouter", state, model: "", vision: false, ...more });
  if (!process.env.OPENROUTER_API_KEY?.trim()) return is("missing");
  try {
    const res = await keyInfo();
    if (res.status === 401 || res.status === 403) return is("rejected");
    if (!res.ok) return is("unreachable");
    const models = await freeModels();
    if (!models.length) return is("no_model");
    const today = ((await res.json()) as { data: KeyInfo }).data.free_model_daily_requests;
    const more = { model: models[0].id, vision: models.some((m) => m.vision), ...(today ? { left: today.remaining, limit: today.limit } : {}) };
    return is(today && today.remaining <= 0 ? "used_up" : "connected", more);
  } catch {
    return is("unreachable");
  }
}

export async function converse(req: EmberRequest, send: Send, signal: AbortSignal) {
  if (!process.env.OPENROUTER_API_KEY?.trim()) throw new ChatError("No OpenRouter key was found.");
  let models = await freeModels();
  if (req.image) models = models.filter((m) => m.vision);
  if (!models.length) throw new ChatError("No free model is available right now.");

  await chat(req, send, (messages, tools, answering) => open(answering ? models.filter((m) => m.id === answering) : models, messages, tools, req.mode, signal));
}

/** Starts a reply with the first free model that accepts it. Free models are often briefly full. */
async function open(models: Free[], messages: unknown[], tools: unknown[], mode: EmberRequest["mode"], signal: AbortSignal) {
  let last = 0;
  for (const { id } of models.slice(0, MAX_ATTEMPTS)) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST", headers: headers(), signal, cache: "no-store",
      body: JSON.stringify({
        model: id, messages, stream: true, max_completion_tokens: 4000,
        reasoning: { effort: EFFORT[mode], exclude: true },
        provider: { max_price: { prompt: 0, completion: 0, request: 0, image: 0 } },
        ...(tools.length ? { tools } : {}),
      }),
    });
    if (res.ok && res.body) return { res, model: id };
    last = res.status;
    console.error("OpenRouter:", id, res.status, (await res.text()).slice(0, 300));
    if (last === 401) throw new ChatError("OpenRouter rejected the key.");
    if (last === 402) throw new ChatError("OpenRouter blocks free models while the account balance is negative.");
    if (last === 429) {
      const today = await keyInfo().then(async (r) => (r.ok ? ((await r.json()) as { data: KeyInfo }).data.free_model_daily_requests : null)).catch(() => null);
      if (today && today.remaining <= 0) throw new ChatError("Today's free requests are used up.");
    }
  }
  throw new ChatError(last === 429 ? "The free models are busy right now. Try again in a minute." : "No free model could answer right now.");
}

export function explain(err: unknown): string {
  return err instanceof ChatError ? err.message : "The connection to OpenRouter broke off.";
}
