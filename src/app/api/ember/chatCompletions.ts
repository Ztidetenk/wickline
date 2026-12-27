import type { EmberRequest } from "@/lib/aiProtocol";
import { MAX_TURNS, SYSTEM, UPDATE_CHART, UpdateChartInput, question, readLines, toolResult, type Send } from "./shared";

/** An error whose message can be shown to the trader as it is. */
export class ChatError extends Error {}

/** Some services attach a signature to a tool call and expect it back untouched. */
interface ToolCall { extra_content?: unknown; id: string; type: "function"; function: { name: string; arguments: string } }
interface Chunk {
  error?: { code?: number; message?: string };
  choices?: { delta?: { content?: string | { type?: string; text?: string }[] | null; reasoning_content?: string | null; tool_calls?: { index?: number; extra_content?: unknown; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[];
}
const TOOL = { type: "function", function: { name: UPDATE_CHART.name, description: UPDATE_CHART.description, parameters: UPDATE_CHART.schema } };

/** Starts one streamed reply. `answering` is the model that has already begun this answer, if any. `thinks` marks a model that needs its own thinking back after a tool call. */
export type Open = (messages: unknown[], tools: unknown[], answering?: string) => Promise<{ res: Response; model: string; thinks?: boolean }>;

/** Holds a conversation with any service that speaks the chat-completions format, drawing on the chart when asked. */
export async function chat(req: EmberRequest, send: Send, open: Open) {
  const text = question(req);
  const messages: unknown[] = [
    { role: "system", content: SYSTEM },
    ...req.messages.slice(0, -1).map((m) => ({ role: m.role, content: m.text })),
    { role: "user", content: req.image ? [{ type: "text", text }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${req.image}` } }] : text },
  ];

  let answering: string | undefined;
  const drawn = new Set<string>();
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // Later turns stay with the model that answered.
    const { res, model, thinks } = await open(messages, turn < MAX_TURNS - 1 ? [TOOL] : [], answering);
    answering = model;

    let said = "";
    let thought = "";
    let reason = "";
    const calls: ToolCall[] = [];
    for await (const line of readLines(res.body!)) {
      if (!line.startsWith("data:")) continue; // keep-alive comments
      const data = line.slice(5).trim();
      if (data === "[DONE]") break;
      const chunk = JSON.parse(data) as Chunk;
      if (chunk.error) { console.error("Ember model:", chunk.error.code, chunk.error.message); throw new ChatError("The model broke off mid-answer."); }
      const choice = chunk.choices?.[0];
      if (thinks && choice?.delta?.reasoning_content) thought += choice.delta.reasoning_content;
      const piece = words(choice?.delta?.content);
      if (piece) { said += piece; send({ type: "text", delta: piece }); }
      for (const part of choice?.delta?.tool_calls ?? []) {
        const call = (calls[part.index ?? 0] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (part.extra_content) call.extra_content = part.extra_content;
        if (part.id) call.id = part.id;
        if (part.function?.name) call.function.name = part.function.name;
        call.function.arguments += part.function?.arguments ?? "";
      }
      if (choice?.finish_reason) reason = choice.finish_reason;
    }
    if (!reason) throw new ChatError("The model stopped before finishing.");
    if (reason === "content_filter") throw new ChatError("The model declined to answer that.");

    const made = calls.filter(Boolean);
    const finish = () => send({ type: "done", model, truncated: reason === "length" });
    if (!made.length || reason === "length") return finish();

    messages.push({ role: "assistant", content: said || null, ...(thought ? { reasoning_content: thought } : {}), tool_calls: made });
    let failed = false;
    for (const call of made) {
      const input = UpdateChartInput.safeParse(parse(call.function.arguments));
      const ok = call.function.name === UPDATE_CHART.name && input.success;
      if (!ok) failed = true;
      else if (!drawn.has(JSON.stringify(input.data))) {
        drawn.add(JSON.stringify(input.data));
        send({ type: "overlays", ...input.data });
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: ok ? `${toolResult(input.data.action)} Now answer the trader.` : "Invalid arguments. Use action show or hide, and groups from levels, fvg, structure." });
    }
    // If the answer came along with the drawing, don't spend another of the day's requests.
    if (!failed && said.trim().length > 120) return finish();
    if (said) send({ type: "text", delta: "\n\n" });
  }
}

/** Most models stream plain strings. Some stream parts, with their thinking in parts of another type. */
const words = (c: string | { type?: string; text?: string }[] | null | undefined) => (Array.isArray(c) ? c.map((p) => (p.type === "text" ? p.text ?? "" : "")).join("") : c);

function parse(json: string): unknown {
  try { return JSON.parse(json); } catch { return null; }
}
