import { z } from "zod";
import { PROVIDERS, cleanKey } from "@/lib/providers";
import { signedOut } from "../../account/session";
import { blocked, invalid, limited, readJson } from "../../guard";
import { connect, models, statusOf } from "../own";
import { cookie, held, ready, type Held } from "../vault";

/** Adds, changes and forgets a visitor's own AI key. The key only ever travels towards the server, never back. */
const Add = z.object({ provider: z.enum(PROVIDERS.map((p) => p.id)), key: z.string().max(1000).transform(cleanKey).pipe(z.string().min(8).max(400).regex(/^[\x21-\x7e]+$/)) });
const Change = z.object({ model: z.string().min(1).max(200) });

const reply = (data: unknown, status = 200, set?: string) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...(set ? { "Set-Cookie": set } : {}) } });

async function check(request: Request, provider: string, key: string, model?: string) {
  let found: { held: Held; models: string[] };
  try { found = await connect(provider, key, model); } catch (err) { return reply({ error: err instanceof Error ? err.message : "That key can't be used." }, 422); }
  return reply({ status: statusOf(found.held), models: found.models }, 200, cookie(request, found.held));
}

/** The models the visitor's key can use, for the picker. */
export async function GET(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "models", 20);
  if (no) return no;
  const mine = held(request);
  if (!mine) return reply({ models: [] });
  try { return reply({ models: (await models(mine.provider, mine.key)).map((m) => m.id) }); } catch { return reply({ models: [mine.model] }); }
}

export async function PUT(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "key", 8);
  if (no) return no;
  const parsed = Add.safeParse(await readJson(request, 4000));
  if (!parsed.success) return invalid("That doesn't look like an API key.");
  try { ready(); } catch { return reply({ error: "This copy of Wickline isn't set up to keep keys yet." }, 503); }
  return check(request, parsed.data.provider, parsed.data.key);
}

export async function PATCH(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "key", 8);
  if (no) return no;
  const mine = held(request);
  const parsed = Change.safeParse(await readJson(request, 4000));
  if (!mine || !parsed.success) return invalid();
  return check(request, mine.provider, mine.key, parsed.data.model);
}

export async function DELETE(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "forget", 20);
  if (no) return no;
  return reply({}, 200, cookie(request, null));
}
