import Anthropic from "@anthropic-ai/sdk";
import type { AiStatus, EmberRequest } from "@/lib/aiProtocol";
import { providerOf, type ProviderId } from "@/lib/providers";
import { ChatError, chat } from "./chatCompletions";
import * as claude from "./claude";
import { modelOptions } from "./nvidia";
import type { Send } from "./shared";
import type { Held } from "./vault";

/** Runs Ember on a visitor's own key, from any service in the list. They all speak the chat-completions format except Claude. */
interface Service {
  base: string;
  /** Models worth starting with, best first. Within one pattern the newest version wins. */
  prefer: RegExp[];
  /** For services that don't publish a usable list. */
  models?: string[];
  /** Anyone can read the list, so reading it doesn't prove the key. */
  open?: boolean;
  /** The most the model may write. Free plans with small allowances count this against the visitor before it is used. */
  max?: number;
}
const OPEN_MODELS = [/kimi-k/i, /glm-[\d.]+$/i, /deepseek-v/i, /qwen-?3/i, /llama/i];
const SERVICES: Record<Exclude<ProviderId, "anthropic">, Service> = {
  openai: { base: "https://api.openai.com/v1", prefer: [/^gpt-[\d.]+-mini$/, /^gpt-[\d.]+$/, /^gpt-/] },
  google: { base: "https://generativelanguage.googleapis.com/v1beta/openai", prefer: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-flash/, /^gemini/] },
  openrouter: { base: "https://openrouter.ai/api/v1", open: true, prefer: [/^google\/gemma.*:free$/, /^(?:z-ai|nvidia)\/.*:free$/, /:free$/] },
  nvidia: { base: "https://integrate.api.nvidia.com/v1", open: true, prefer: [/^moonshotai\/kimi-k3\.1-pro$/, /nemotron-[\d.]+-ultra/, /nemotron-[\d.]+-super/] },
  groq: { base: "https://api.groq.com/openai/v1", prefer: [/gpt-oss-120b/, ...OPEN_MODELS], max: 2000 },
  xai: { base: "https://api.x.ai/v1", prefer: [/^grok-[\d.]+-fast/, /^grok-\d/] },
  deepseek: { base: "https://api.deepseek.com/v1", prefer: [/chat|flash/, /./] },
  moonshot: { base: "https://api.moonshot.ai/v1", prefer: [/^kimi-k[\d.]+/, /./] },
  mistral: { base: "https://api.mistral.ai/v1", prefer: [/^mistral-medium-latest$/, /^mistral-large-latest$/, /^mistral-small-latest$/] },
  qwen: { base: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", prefer: [/^qwen-plus$/, /^qwen[\d.]*-plus/, /^qwen/] },
  zai: { base: "https://api.z.ai/api/paas/v4", prefer: [/^glm-[\d.]+$/, /^glm/] },
  minimax: { base: "https://api.minimax.io/v1", prefer: [/^MiniMax-M/i] },
  perplexity: { base: "https://api.perplexity.ai", prefer: [/^sonar$/], models: ["sonar", "sonar-pro", "sonar-reasoning-pro"] },
  cohere: { base: "https://api.cohere.ai/compatibility/v1", prefer: [/^command-a/, /^command/] },
  together: { base: "https://api.together.xyz/v1", prefer: OPEN_MODELS },
  fireworks: { base: "https://api.fireworks.ai/inference/v1", prefer: OPEN_MODELS },
  cerebras: { base: "https://api.cerebras.ai/v1", prefer: [/gpt-oss-120b/, ...OPEN_MODELS], max: 4000 },
  sambanova: { base: "https://api.sambanova.ai/v1", open: true, prefer: OPEN_MODELS },
  huggingface: { base: "https://router.huggingface.co/v1", open: true, prefer: OPEN_MODELS },
};
/** The Claude models this app has been written for. */
const CLAUDE = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2"];

const NOT_CHAT = /embed|whisper|tts|audio|speech|voice|transcri|realtime|moderation|guard|rerank|image|dall-e|sora|veo|imagen|lyria|video|ocr|parse|search|aqa|babbage|davinci|instruct-0914|reward|retriev|robotics|computer-use|live|translate/i;
const SEES = /gpt-(?:4o|4\.1|[5-9])|^o[134]|gemini|gemma-[3-9]|grok-[4-9]|pixtral|mistral-(?:medium|large|small)|[-/]vl|vision|kimi-k(?:2\.[5-9]|[3-9])|omni|llama-4|maverick|scout/i;

const WAIT = 15_000;
const nameOf = (id: string) => providerOf(id)?.name ?? "The AI service";
const serviceOf = (id: string) => SERVICES[id as keyof typeof SERVICES] as Service | undefined;

function call(service: Service, key: string, path: string, signal: AbortSignal, body?: object) {
  return fetch(service.base + path, {
    // A redirect could carry the key to another address, so none is followed.
    method: body ? "POST" : "GET", cache: "no-store", redirect: "error", signal, body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/json" } : {}) },
  });
}

/** What went wrong, from the status and the wording. The service's own text may quote part of the key, so it is never shown or logged. */
async function trouble(res: Response) {
  const text = (await res.text().catch(() => "")).slice(0, 4000);
  if (res.status === 402 || /insufficient[_ ](?:quota|balance|credit|funds)|credit balance|exceeded your current quota|billing|payment required/i.test(text)) return "credit";
  if (res.status === 401 || /api[_ ]key[_ ](?:not valid|invalid)|(?:invalid|incorrect) api[_ ]key/i.test(text)) return "rejected";
  if (res.status === 403) return "forbidden";
  if (res.status === 404) return "missing";
  if (res.status === 413) return "large";
  if (res.status === 429) return "busy";
  return res.status < 500 ? "refused" : "down";
}
const sorry = (provider: string, why: string) => {
  const name = nameOf(provider);
  return ({
    credit: `The key works, but that ${name} account has no credit left.`,
    rejected: `${name} rejected that key. Check that you copied all of it.`,
    forbidden: `${name} won't let that key use this model.`,
    missing: `${name} no longer offers that model. Pick another one.`,
    large: `The question is too large for that ${name} account's limit. Pick another model or start a new chat.`,
    busy: `${name} is limiting that account right now. Try again in a minute.`,
    refused: `${name} couldn't use that model for charts. Pick another one.`,
  } as Record<string, string>)[why] ?? `${name} can't be reached right now. Try again in a minute.`;
};

interface Listed { id: string; type?: string; architecture?: { input_modalities?: string[] }; capabilities?: { vision?: boolean; completion_chat?: boolean }; supported_parameters?: string[] }
interface Option { id: string; vision: boolean }

/** The chat models a key can use, by name. */
export async function models(provider: string, key: string): Promise<Option[]> {
  if (provider === "anthropic") {
    const found = new Set<string>();
    for await (const m of claude.client(key).models.list({ limit: 100 })) found.add(m.id);
    return CLAUDE.filter((id) => found.has(id)).map((id) => ({ id, vision: true }));
  }
  const service = serviceOf(provider);
  if (!service) throw new ChatError("That AI isn't supported.");
  if (service.models) return service.models.map((id) => ({ id, vision: false }));
  const signal = AbortSignal.timeout(WAIT);
  let list: Listed[];
  if (provider === "google") {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key }, cache: "no-store", redirect: "error", signal });
    if (!res.ok) throw new ChatError(sorry(provider, await trouble(res)));
    const { models: all = [] } = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    list = all.filter((m) => m.supportedGenerationMethods?.includes("generateContent")).map((m) => ({ id: m.name.replace(/^models\//, "") }));
  } else {
    const res = await call(service, key, "/models", signal);
    if (!res.ok) throw new ChatError(sorry(provider, await trouble(res)));
    const json = (await res.json()) as Listed[] | { data?: Listed[] };
    list = Array.isArray(json) ? json : json.data ?? [];
  }
  return list
    .filter((m) => typeof m.id === "string" && m.id.length <= 200 && !NOT_CHAT.test(m.id) && (!m.type || /chat|model/.test(m.type)) && m.capabilities?.completion_chat !== false && (!m.supported_parameters || m.supported_parameters.includes("tools")))
    .map((m) => ({ id: m.id, vision: m.architecture?.input_modalities?.includes("image") ?? m.capabilities?.vision ?? SEES.test(m.id) }))
    .sort((a, b) => a.id.localeCompare(b.id)).slice(0, 600);
}

const version = (id: string) => Number(/\d+(?:\.\d+)?/.exec(id)?.[0] ?? 0);
const dated = (id: string) => Number(/preview|exp|\d{4}-?\d{2}-?\d{2}|-\d{3,4}$/.test(id));
/** The models to try first for a new key, best first. */
function best(provider: string, list: Option[]) {
  if (provider === "anthropic") return list;
  const { prefer } = serviceOf(provider)!;
  const rank = (id: string) => { const i = prefer.findIndex((p) => p.test(id)); return i < 0 ? prefer.length : i; };
  return [...list].sort((a, b) => rank(a.id) - rank(b.id) || dated(a.id) - dated(b.id) || version(b.id) - version(a.id) || a.id.length - b.id.length);
}

type Shape = Pick<Held, "tools" | "limit">;
const SHAPES: Shape[] = [{ tools: true, limit: "max_tokens" }, { tools: true, limit: "max_completion_tokens" }, { tools: false, limit: "max_tokens" }, { tools: false, limit: "max_completion_tokens" }];
const PROBE = { type: "function", function: { name: "noop", description: "Does nothing.", parameters: { type: "object", properties: {} } } };

/** Asks a model for a word or two, which settles whether the key works, whether it has credit, and what the model accepts. */
async function attempt(provider: string, key: string, model: string): Promise<{ shape: Shape } | { why: string }> {
  const service = serviceOf(provider)!;
  const signal = AbortSignal.timeout(WAIT);
  let why = "down";
  for (const shape of provider === "openai" ? [SHAPES[1], SHAPES[0], SHAPES[3]] : SHAPES) {
    let res: Response;
    try {
      res = await call(service, key, "/chat/completions", signal, { model, messages: [{ role: "user", content: "Reply with OK." }], [shape.limit]: 16, ...(shape.tools ? { tools: [PROBE] } : {}) });
    } catch { return { why: "down" }; }
    if (res.ok) { await res.body?.cancel(); return { shape }; }
    why = await trouble(res);
    if (why === "busy") return { shape }; // the key and the model are fine, only the moment isn't
    if (why !== "refused") return { why };
  }
  return { why };
}

/** Checks a key and picks a model, or checks the model the visitor picked. Throws words for the visitor if it can't be used. */
export async function connect(provider: string, key: string, wanted?: string): Promise<{ held: Held; models: string[] }> {
  try {
    const list = await models(provider, key);
    const order = wanted ? list.filter((m) => m.id === wanted) : best(provider, list).slice(0, 3);
    if (!order.length) throw new ChatError(wanted ? sorry(provider, "missing") : `That key works, but ${nameOf(provider)} offers it no chat model.`);
    const names = list.map((m) => m.id);
    if (provider === "anthropic") return { held: { provider, key, model: order[0].id, vision: true, tools: true, limit: "max_tokens" }, models: names };
    let why = "down";
    for (const m of order) {
      const got = await attempt(provider, key, m.id);
      if ("shape" in got) return { held: { provider, key, model: m.id, vision: m.vision, ...got.shape }, models: names };
      why = got.why;
      if (why === "rejected" || why === "credit" || (why === "forbidden" && serviceOf(provider)!.open)) break;
    }
    throw new ChatError(sorry(provider, why === "forbidden" && serviceOf(provider)?.open ? "rejected" : why));
  } catch (err) {
    if (err instanceof ChatError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new ChatError(sorry(provider, "rejected"));
    if (err instanceof Anthropic.APIError && err.status) throw new ChatError(claude.explain(err));
    throw new ChatError(sorry(provider, "down"));
  }
}

export const statusOf = (h: Held): AiStatus => ({ engine: "own", state: "connected", model: h.model, vision: h.vision, provider: nameOf(h.provider) });

/** The same three functions every engine has, bound to one visitor's key. */
export const engineFor = (h: Held) => ({
  status: async () => statusOf(h),
  async converse(req: EmberRequest, send: Send, signal: AbortSignal) {
    if (h.provider === "anthropic") return claude.converse(req, send, signal, h);
    const service = serviceOf(h.provider);
    if (!service) throw new ChatError("That AI isn't supported.");
    const open = (image: boolean) => async (messages: unknown[], tools: unknown[]) => {
      const res = await call(service, h.key, "/chat/completions", signal, {
        model: h.model, messages, stream: true, [h.limit]: service.max ?? 8000,
        ...(h.provider === "nvidia" ? modelOptions(h.model, req.mode === "Deep") : {}), ...(tools.length && h.tools ? { tools } : {}),
      });
      if (res.ok && res.body) return { res, model: h.model, thinks: true };
      const why = await trouble(res);
      console.error("Visitor's key:", h.provider, h.model, res.status, why);
      if (image && (why === "refused" || why === "large" || why === "missing")) throw new PictureError();
      throw new ChatError(sorry(h.provider, why));
    };
    try {
      if (req.image && !h.vision) throw new PictureError();
      await chat(req, send, open(!!req.image));
    } catch (err) {
      if (!(err instanceof PictureError)) throw err;
      send({ type: "text", delta: "This model can't open pictures, so this answer uses only the chart data.\n\n" });
      await chat({ ...req, image: undefined }, send, open(false));
    }
  },
  explain: (err: unknown) => (h.provider === "anthropic" ? claude.explain(err) : err instanceof ChatError ? err.message : `The connection to ${nameOf(h.provider)} broke off.`),
});
class PictureError extends Error {}
