import type { AiStatus, EmberRequest } from "@/lib/aiProtocol";
import { MAX_TURNS, SYSTEM, UPDATE_CHART, UpdateChartInput, question, readLines, toolResult, type Send } from "./shared";

/** A free model running on this computer through Ollama. Nothing is sent over the internet. */
const BASE = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const PREFERRED = ["qwen3.5", "qwen3-vl", "gemma4", "qwen3", "qwen2.5", "llama3.1", "llama3.2"];
/** Enough for the chart snapshot, some history and a reply, while fitting an 8 GB graphics card. */
const CONTEXT = 8192;
const REPLY_TOKENS = { Fast: 300, Auto: 700, Deep: 1400 } as const;
const HISTORY_CHARS = 5000;

class OllamaError extends Error {}
interface Tag { name: string; size: number; remote_host?: string }
interface ToolCall { function: { name: string; arguments: unknown } }
interface ChatMessage { role: "system" | "user" | "assistant" | "tool"; content: string; images?: string[]; tool_calls?: ToolCall[]; tool_name?: string }
interface Chunk { message?: { content?: string; tool_calls?: ToolCall[] }; done?: boolean; done_reason?: string; error?: string }

/** Ollama can also list models that run in its cloud. Those need an account, so they are never used. */
const isLocal = (m: Tag) => m.size > 0 && !m.remote_host && !/[:-]cloud$/.test(m.name);

export async function status(): Promise<AiStatus> {
  const is = (state: AiStatus["state"], model = "", vision = false): AiStatus => ({ engine: "ollama", state, model, vision });
  try {
    const res = await fetch(`${BASE}/api/tags`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!res.ok) return is("offline");
    const { models = [] } = (await res.json()) as { models?: Tag[] };
    const wanted = process.env.OLLAMA_MODEL;
    const rank = (m: Tag) => { const i = PREFERRED.findIndex((p) => m.name.startsWith(`${p}:`)); return i < 0 ? PREFERRED.length : i; };
    const candidates = models.filter((m) => isLocal(m) && (!wanted || m.name === wanted || m.name === `${wanted}:latest`)).sort((a, b) => rank(a) - rank(b));
    for (const m of candidates) {
      const show = await fetch(`${BASE}/api/show`, { method: "POST", body: JSON.stringify({ model: m.name }), cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!show.ok) continue;
      const { capabilities = [] } = (await show.json()) as { capabilities?: string[] };
      if (capabilities.includes("tools")) return is("connected", m.name, capabilities.includes("vision"));
    }
    return is("no_model");
  } catch {
    return is("offline");
  }
}

export async function converse(req: EmberRequest, send: Send, signal: AbortSignal) {
  const { state, model, vision } = await status();
  if (state === "offline") throw new OllamaError("Ollama isn't running.");
  if (state !== "connected") throw new OllamaError("No usable model is installed in Ollama.");

  // Keep the newest history that fits. Ollama would otherwise cut the prompt from the front, losing the instructions.
  const history: ChatMessage[] = [];
  let room = HISTORY_CHARS;
  for (const m of req.messages.slice(0, -1).reverse()) {
    room -= m.text.length;
    if (room < 0) break;
    history.unshift({ role: m.role, content: m.text });
  }
  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM }, ...history,
    { role: "user", content: question(req), ...(req.image && vision ? { images: [req.image] } : {}) },
  ];

  const drawn = new Set<string>();
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await fetch(`${BASE}/api/chat`, {
      method: "POST", signal, cache: "no-store",
      body: JSON.stringify({
        model, messages, stream: true, think: false, keep_alive: "15m",
        // The last turn has no tools, so a small model can't loop on them and never answer.
        ...(turn < MAX_TURNS - 1 ? { tools: [{ type: "function", function: { name: UPDATE_CHART.name, description: UPDATE_CHART.description, parameters: UPDATE_CHART.schema } }] } : {}),
        options: { num_ctx: CONTEXT, num_predict: REPLY_TOKENS[req.mode], temperature: 0.2 },
      }),
    });
    if (!res.ok || !res.body) throw new OllamaError(`Ollama couldn't run ${model}.`);

    let text = "";
    let reason = "";
    const calls: ToolCall[] = [];
    for await (const line of readLines(res.body)) {
      const chunk = JSON.parse(line) as Chunk;
      if (chunk.error) { console.error("Ollama:", chunk.error); throw new OllamaError(`Ollama couldn't finish the reply with ${model}.`); }
      if (chunk.message?.content) { text += chunk.message.content; send({ type: "text", delta: chunk.message.content }); }
      if (chunk.message?.tool_calls) calls.push(...chunk.message.tool_calls);
      if (chunk.done) reason = chunk.done_reason ?? "stop";
    }
    if (!reason) throw new OllamaError("Ollama stopped before finishing.");
    if (!calls.length) return send({ type: "done", model, truncated: reason === "length" });

    messages.push({ role: "assistant", content: text, tool_calls: calls });
    for (const call of calls) {
      const input = UpdateChartInput.safeParse(call.function.arguments);
      const ok = call.function.name === UPDATE_CHART.name && input.success;
      if (ok && !drawn.has(JSON.stringify(input.data))) {
        drawn.add(JSON.stringify(input.data));
        send({ type: "overlays", ...input.data });
      }
      messages.push({ role: "tool", tool_name: call.function.name, content: ok ? `${toolResult(input.data.action)} Now answer the trader.` : "Invalid arguments. Use action show or hide, and groups from levels, fvg, structure." });
    }
    if (text) send({ type: "text", delta: "\n\n" });
  }
}

export function explain(err: unknown): string {
  return err instanceof OllamaError ? err.message : "The connection to Ollama broke off.";
}
