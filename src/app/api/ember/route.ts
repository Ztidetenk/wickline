import { EmberRequestSchema, type AiStatus, type EmberEvent } from "@/lib/aiProtocol";
import { isOwner, sessionOf, signedOut } from "../account/session";
import { ChatError } from "./chatCompletions";
import { blocked, invalid, limited, readJson } from "../guard";
import * as claude from "./claude";
import * as nvidia from "./nvidia";
import * as ollama from "./ollama";
import * as openrouter from "./openrouter";
import { engineFor } from "./own";
import { held } from "./vault";

const ENGINES = { claude, nvidia, ollama, openrouter };

/**
 * A visitor's own key always comes first. Without one, the owner of this copy gets whatever they have set up: free cloud models by
 * default, because having a Claude key on the machine is not enough to start spending money. Nobody else can use the owner's key.
 */
function pick(request: Request) {
  const mine = held(request);
  return mine ? engineFor(mine) : isOwner(sessionOf(request)) ? shared() : none;
}
const none = {
  status: async (): Promise<AiStatus> => ({ engine: "openrouter", state: "missing", model: "", vision: false }),
  converse: async () => { throw new ChatError("Connect your own AI key first."); },
  explain: (err: unknown) => (err instanceof ChatError ? err.message : "Something went wrong."),
} satisfies Pick<typeof openrouter, "status" | "converse" | "explain">;
const shared = () => ENGINES[process.env.EMBER_AI as keyof typeof ENGINES] ?? (process.env.NVIDIA_API_KEY?.trim() ? nvidia : openrouter);

/** The largest picture the schema accepts, plus the chart and the conversation. */
const MAX_BODY = 7_800_000;

export async function GET(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "status", 30);
  if (no) return no;
  return Response.json(await pick(request).status(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "ember", 12);
  if (no) return no;
  const parsed = EmberRequestSchema.safeParse(await readJson(request, MAX_BODY));
  if (!parsed.success || parsed.data.messages.at(-1)!.role !== "user") return invalid();

  const engine = pick(request);
  const encoder = new TextEncoder();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort());

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: EmberEvent) => { if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)); };
      try {
        await engine.converse(parsed.data, send, abort.signal);
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error("Ember request failed:", err instanceof Error ? `${err.name}: ${err.message}` : err);
          send({ type: "error", message: engine.explain(err) });
        }
      } finally {
        try { controller.close(); } catch { /* the browser already hung up */ }
      }
    },
    // Stop generating as soon as the browser stops listening.
    cancel() { abort.abort(); },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" } });
}
