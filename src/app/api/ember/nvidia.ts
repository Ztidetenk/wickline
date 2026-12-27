import type { AiStatus, EmberRequest } from "@/lib/aiProtocol";
import { cleanKey } from "@/lib/providers";
import { ChatError, chat } from "./chatCompletions";
import type { Send } from "./shared";

/**
 * NVIDIA's hosted trial (build.nvidia.com). It runs on free trial credits; when they run out, calls fail until the owner
 * chooses to subscribe. Not every account can use every model, so a model that answers "not found" is skipped for a while.
 */
const URL = `${process.env.NVIDIA_URL || "https://integrate.api.nvidia.com/v1"}/chat/completions`;
/** A model's own settings, or none for a model this app hasn't been set up for. */
export const modelOptions = (id: string, deep: boolean) => MODELS.find((m) => m.id === id)?.options(deep) ?? {};

interface Model { id: string; vision: boolean; thinks?: boolean; options: (deep: boolean) => object }
/** Each family has its own switch for how long to think. */
const nemotron = (deep: boolean) => ({ max_tokens: 4000, chat_template_kwargs: deep ? { enable_thinking: true, medium_effort: true } : { enable_thinking: false } });
/** Kimi always thinks, and its thinking counts towards the limit. */
const kimi = (deep: boolean) => ({ max_tokens: deep ? 16_000 : 8000, reasoning_effort: deep ? "high" : "low" });
/** In order of preference. The next one answers when the one before it can't. */
const MODELS: Model[] = [
  { id: "moonshotai/kimi-k3.1-pro", vision: true, thinks: true, options: kimi },
  { id: "nvidia/nemotron-3-ultra-550b-a55b", vision: false, options: nemotron },
  { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", vision: true, options: nemotron },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", vision: false, options: nemotron }, // takes images on paper, but never answered one in testing
];
const HOUR = 3_600_000;
const START_TIMEOUT = 25_000;

const key = () => cleanKey(process.env.NVIDIA_API_KEY ?? "");
/** Anything else, such as the dots of a hidden key, can't be sent at all, which would look like a connection problem. */
const sendable = (k: string) => /^[\x21-\x7e]+$/.test(k);
/** When each model may be tried again. */
const blocked = new Map<string, number>();
const rest = (id: string, ms: number) => blocked.set(id, Date.now() + ms);
/** Long enough that a silent model doesn't hold up every question, short enough that it soon gets another chance. */
const SILENT = 5 * 60_000;
const usable = () => MODELS.filter((m) => Date.now() >= (blocked.get(m.id) ?? 0));
let checked: { at: number; status: AiStatus } | null = null;

class ImageError extends ChatError {}

/** Sends a request and waits a limited time for it to start. Reading the reply afterwards isn't timed. */
async function post(body: object, signal?: AbortSignal) {
  const timer = new AbortController();
  const id = setTimeout(() => timer.abort(), START_TIMEOUT);
  try {
    return await fetch(URL, {
      method: "POST", cache: "no-store", body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      signal: signal ? AbortSignal.any([signal, timer.signal]) : timer.signal,
    });
  } finally {
    clearTimeout(id);
  }
}

/** The model list is public, so the only way to learn what this key can use is to ask each model for one word. */
export async function status(): Promise<AiStatus> {
  const is = (state: AiStatus["state"], more: Partial<AiStatus> = {}): AiStatus => ({ engine: "nvidia", state, model: "", vision: false, ...more });
  const k = key();
  if (!k) return is("missing");
  if (!sendable(k)) return is("rejected");
  if (checked && Date.now() - checked.at < HOUR) return checked.status;
  let last = 0;
  // A 401 or 403 can mean a bad key, or only that this account may not use that model. It is the key if every model says so.
  const refused: string[] = [];
  const tried = usable();
  for (const m of tried) {
    const res = await post({ model: m.id, ...m.options(false), max_tokens: 1, messages: [{ role: "user", content: "Hi" }] }).catch(() => null);
    last = res?.status ?? 0;
    await res?.body?.cancel();
    if (res?.ok) {
      refused.forEach((id) => rest(id, HOUR));
      const status = is("connected", { model: m.id, vision: usable().some((u) => u.vision) });
      checked = { at: Date.now(), status };
      return status;
    }
    if (last === 402) return is("used_up");
    if (last === 401 || last === 403) refused.push(m.id);
    if (last === 404) rest(m.id, HOUR);
    if (!last) rest(m.id, SILENT);
  }
  if (tried.length && refused.length === tried.length) return is("rejected");
  return is(refused.length || last === 404 || !usable().length ? "no_model" : "unreachable");
}

export async function converse(req: EmberRequest, send: Send, signal: AbortSignal) {
  const k = key();
  if (!k) throw new ChatError("No NVIDIA key was found.");
  if (!sendable(k)) throw new ChatError("NVIDIA rejected the key.");
  try {
    await talk(req, send, signal);
  } catch (err) {
    if (!(err instanceof ImageError)) throw err;
    // Nothing has been written yet, so answer from the chart instead, and say so.
    send({ type: "text", delta: "NVIDIA couldn't open your picture just now, so this answer uses only the chart data.\n\n" });
    await talk({ ...req, image: undefined }, send, signal);
  }
}

async function talk(req: EmberRequest, send: Send, signal: AbortSignal) {
  await chat(req, send, async (messages, tools, answering) => {
    let last = 0;
    const refused: string[] = [];
    const tried = usable().filter((m) => (answering ? m.id === answering : !req.image || m.vision));
    for (const { id, thinks, options } of tried) {
      const res = await post({
        model: id, messages, stream: true, ...options(req.mode === "Deep"), ...(tools.length ? { tools } : {}),
      }, signal).catch((err) => { if (signal.aborted) throw err; return null; });
      if (res?.ok && res.body) {
        if (refused.length) { refused.forEach((x) => rest(x, HOUR)); checked = null; }
        return { res, model: id, thinks };
      }
      last = res?.status ?? 0;
      console.error("NVIDIA:", id, last || "no answer in time");
      await res?.body?.cancel();
      if (last === 404) { rest(id, HOUR); checked = null; }
      if (!last) { rest(id, SILENT); checked = null; }
      if (last === 401 || last === 403) refused.push(id);
      if (last === 402) { checked = null; throw new ChatError("Your free NVIDIA credits are used up."); }
    }
    if (!req.image && tried.length && refused.length === tried.length) { checked = null; throw new ChatError("NVIDIA rejected the key."); }
    if (req.image && !answering) throw new ImageError("NVIDIA couldn't open the picture.");
    throw new ChatError(last === 429 ? "NVIDIA's free models are busy. Try again in a minute." : "No NVIDIA model could answer right now.");
  });
}

export function explain(err: unknown): string {
  return err instanceof ChatError ? err.message : "The connection to NVIDIA broke off.";
}
