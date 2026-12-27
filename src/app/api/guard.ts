import { ALLOWED_HOSTS } from "./hosts";

/**
 * Only this app's own pages may use its routes: they spend the owner's free AI allowance, and Upstox's data is for the owner's
 * private use. Checking the host name as well stops another site from pointing its own domain at this machine.
 */
export function blocked(request: Request) {
  const host = request.headers.get("host") ?? "";
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const sameOrigin = origin ? URL.canParse(origin) && new URL(origin).host === host : request.method === "GET";
  if (!wrongHost(request) && sameOrigin && (!site || site === "same-origin")) return null;
  return refused();
}
const refused = () => Response.json({ error: "Only Wickline's own pages can use this." }, { status: 403 });

/** Checks only the address. For the one route another site has to lead people back to, which has its own proof of who they are. */
export function wrongHost(request: Request) {
  const host = `http://${request.headers.get("host") ?? ""}`;
  return ALLOWED_HOSTS.has(URL.canParse(host) ? new URL(host).hostname : "") ? null : refused();
}

const hits = new Map<string, number[]>();

/**
 * Allows `max` requests in any `seconds`-long stretch for each visitor and route, or for each `who` when one is given. The count lives in this server's memory, so on a
 * host that runs several copies of the app each copy keeps its own.
 */
export function limited(request: Request, route: string, max: number, seconds = 60, whom?: string) {
  const who = whom ?? request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-real-ip") ?? "local";
  const key = `${route}|${who}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < seconds * 1000);
  const full = recent.length >= max;
  if (!full) recent.push(now);
  hits.delete(key);
  hits.set(key, recent);
  while (hits.size > 2000) hits.delete(hits.keys().next().value!);
  if (!full) return null;
  const wait = Math.max(1, Math.ceil((recent[0] + seconds * 1000 - now) / 1000));
  const later = wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`;
  return Response.json({ error: `Too many requests. Try again in ${later}.` }, { status: 429, headers: { "Retry-After": String(wait), "Cache-Control": "no-store" } });
}

/** Reads a JSON body without ever holding more than `max` bytes of it. Returns null if it is too big or isn't JSON. */
export async function readJson(request: Request, max: number): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body) return null;
  if (Number(request.headers.get("content-length")) > max) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > max) return null;
      parts.push(chunk);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch { return null; }
}

export const ok = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "no-store" } });
export const invalid = (error = "Invalid request.") => Response.json({ error }, { status: 400 });

/** The details go to the server's log only. */
export function failed(err: unknown) {
  console.error("Stock data request failed:", err instanceof Error ? `${err.name}: ${err.message}` : err);
  return Response.json({ error: "Stock prices couldn't be loaded." }, { status: 502 });
}
