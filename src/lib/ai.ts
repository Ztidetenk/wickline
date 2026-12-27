import { signedFetch } from "./account";
import { EmberEventSchema, type AiStatus, type EmberEvent, type EmberRequest } from "./aiProtocol";
import type { Block, Message } from "./types";

export async function fetchAiStatus(): Promise<AiStatus> {
  try {
    const res = await signedFetch("/api/ember", { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as AiStatus;
  } catch {
    return { engine: "openrouter", state: "unreachable", model: "", vision: false };
  }
}

/** Adds, changes or forgets this visitor's own key. The server keeps it in a cookie that page scripts can't read. */
export async function changeKey(method: "PUT" | "PATCH" | "DELETE", body?: { provider: string; key: string } | { model: string }): Promise<{ status?: AiStatus; models?: string[]; error?: string }> {
  try {
    const res = await signedFetch("/api/ember/key", { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    return (await res.json()) as { status?: AiStatus; models?: string[]; error?: string };
  } catch { return { error: "Wickline's server can't be reached. Check your connection and try again." }; }
}
export async function keyModels(): Promise<string[]> {
  try { return ((await (await signedFetch("/api/ember/key", { cache: "no-store" })).json()) as { models?: string[] }).models ?? []; } catch { return []; }
}

/** Wickline's own limit on questions per minute was reached. */
export class CooldownError extends Error {
  readonly seconds: number;
  constructor(seconds: number) { super(`That's a lot of questions at once. Ember's AI is ready again in ${seconds} seconds.`); this.seconds = seconds; }
}

/** Sends one question and calls onEvent for each streamed event. Rejects if the stream ends without an outcome. */
export async function askModel(body: EmberRequest, signal: AbortSignal, onEvent: (e: EmberEvent) => void) {
  const res = await signedFetch("/api/ember", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (res.status === 429) throw new CooldownError(Math.min(120, Math.max(1, Number(res.headers.get("Retry-After")) || 30)));
  if (!res.ok || !res.body) throw new Error("The request to the Wickline server failed.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let settled = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const parsed = EmberEventSchema.safeParse(readLine(line));
      if (!parsed.success) continue; // not something Ember is allowed to send
      const event = parsed.data;
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") settled = true;
      onEvent(event);
    }
  }
  if (!settled) throw new Error("The connection to the model broke off.");
}

function readLine(line: string): unknown {
  try { return JSON.parse(line); } catch { return null; }
}

/** The small Markdown subset Ember is asked to write: headings, lists and paragraphs. */
export function parseBlocks(text: string): Block[] {
  const out: Block[] = [];
  let open = false; // whether the next line continues the current paragraph
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const last = out[out.length - 1];
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)/.exec(line);
    const heading = /^#{1,4}\s+(.*)/.exec(line);
    if (!line) open = false;
    else if (heading) { out.push({ kind: "heading", text: heading[1].replace(/\*\*/g, "") }); open = false; }
    else if (item) { if (last?.kind === "list") last.items.push(item[1]); else out.push({ kind: "list", items: [item[1]] }); open = false; }
    else if (open && last?.kind === "text") last.text += ` ${line}`;
    else { out.push({ kind: "text", text: line }); open = true; }
  }
  return out;
}

/** Flattens a stored message back to plain text for the conversation history. */
export function messageText(m: Message): string {
  return m.blocks.flatMap((b): string[] => {
    if (b.kind === "text" || b.kind === "heading") return [b.text];
    if (b.kind === "list") return [b.items.map((i) => `- ${i}`).join("\n")];
    if (b.kind === "levels") return [`[Shown on the chart: ${b.items.map((i) => `${i.label} ${i.price}`).join("; ")}]`];
    return [];
  }).join("\n").trim().slice(0, 12_000);
}

/** Re-encodes an image as JPEG at a size models read well, whatever format it arrived in. */
export async function toJpeg(src: string, max = 1568): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88);
}
