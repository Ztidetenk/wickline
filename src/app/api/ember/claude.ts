import Anthropic from "@anthropic-ai/sdk";
import { CredentialsError } from "@anthropic-ai/sdk/core/error";
import type { AiStatus, EmberRequest } from "@/lib/aiProtocol";
import { MAX_TURNS, SYSTEM, UPDATE_CHART, UpdateChartInput, question, toolResult, type Send } from "./shared";

/** Claude, billed per use. Reached with a visitor's own key, or with the owner's when EMBER_AI=claude is set on the server. */
const MODEL = "claude-opus-5-6";
const EFFORT = { Fast: "low", Auto: "medium", Deep: "high" } as const;
const TOOLS: Anthropic.Beta.BetaTool[] = [{
  name: UPDATE_CHART.name, description: UPDATE_CHART.description, input_schema: UPDATE_CHART.schema, eager_input_streaming: true,
}];

/** Uses only the key it is given, never the credentials of the computer it runs on. */
export const client = (key: string) => new Anthropic({ apiKey: key, authToken: null, maxRetries: 1, timeout: 60_000 });

/** Checks the credentials with a free metadata call. The key itself never leaves the server. */
export async function status(): Promise<AiStatus> {
  const is = (state: AiStatus["state"]): AiStatus => ({ engine: "claude", state, model: MODEL, vision: true });
  try {
    await new Anthropic({ maxRetries: 0, timeout: 8000 }).models.retrieve(MODEL);
    return is("connected");
  } catch (err) {
    if (err instanceof CredentialsError) return is("missing");
    if (err instanceof Anthropic.AuthenticationError) return is("rejected");
    if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) return is("no_access");
    return is("unreachable");
  }
}

export async function converse(req: EmberRequest, send: Send, signal: AbortSignal, own?: { key: string; model: string }) {
  const api = own ? client(own.key) : new Anthropic();
  const model = own?.model ?? MODEL;
  const history = req.messages.slice(0, -1).map((m): Anthropic.Beta.BetaMessageParam => ({ role: m.role, content: m.text }));
  const latest: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (req.image) latest.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: req.image } });
  latest.push({ type: "text", text: question(req) });
  const messages: Anthropic.Beta.BetaMessageParam[] = [...history, { role: "user", content: latest }];
  // The API needs the first turn to come from the user.
  while (messages[0].role !== "user") messages.shift();

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const stream = api.beta.messages.stream({
      model,
      max_tokens: 16_000,
      output_config: { effort: EFFORT[req.mode] },
      system: SYSTEM,
      tools: TOOLS,
      messages,
      // If a safety classifier declines a harmless chart question, another Claude model answers instead.
      // Haiku has no such fallback.
      ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    }, { signal });
    stream.on("text", (delta) => send({ type: "text", delta }));
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") return send({ type: "error", message: "Claude declined to answer that." });
    if (message.stop_reason !== "tool_use")
      return send({ type: "done", model: message.model, truncated: message.stop_reason === "max_tokens" });

    // After a mid-answer fallback, the first model's reasoning and tool calls must not be replayed or run.
    const boundary = message.content.findLastIndex((b) => b.type === "fallback");
    const kept = message.content.filter((b, i) => i >= boundary || !["thinking", "redacted_thinking", "tool_use"].includes(b.type));
    const results = kept.filter((b) => b.type === "tool_use").map((call): Anthropic.Beta.BetaToolResultBlockParam => {
      const input = UpdateChartInput.safeParse(call.input);
      if (call.name !== "update_chart" || !input.success)
        return { type: "tool_result", tool_use_id: call.id, is_error: true, content: JSON.stringify({ INVALID_INPUT: call.input }) };
      send({ type: "overlays", ...input.data });
      return { type: "tool_result", tool_use_id: call.id, content: toolResult(input.data.action) };
    });
    if (!results.length) return send({ type: "done", model: message.model, truncated: false });
    messages.push({ role: "assistant", content: kept }, { role: "user", content: results });
    send({ type: "text", delta: "\n\n" });
  }
  send({ type: "done", model, truncated: true });
}

/** Words the trader can act on. Raw API errors stay in the server log. */
export function explain(err: unknown): string {
  if (err instanceof CredentialsError) return "No Claude API key or sign-in was found.";
  if (err instanceof Anthropic.AuthenticationError) return "Claude rejected the API key or sign-in.";
  if (err instanceof Anthropic.PaymentRequiredError) return "The Claude account has a billing problem.";
  if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) return "This Claude account can't use that model.";
  if (err instanceof Anthropic.RateLimitError) return "The Claude account has hit a rate or spend limit.";
  if (err instanceof Anthropic.BadRequestError) return "Claude couldn't accept that request. Check the account's credit balance and data retention setting.";
  if (err instanceof Anthropic.InternalServerError) return "Claude is overloaded or down right now.";
  if (err instanceof Anthropic.APIConnectionError) return "The Claude API couldn't be reached.";
  return "The connection to Claude broke off.";
}
