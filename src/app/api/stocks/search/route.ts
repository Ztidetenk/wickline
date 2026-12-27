import { z } from "zod";
import { isOwner, sessionOf, signedOut } from "../../account/session";
import { blocked, failed, invalid, limited, ok } from "../../guard";
import { search } from "../catalogue";

const Query = z.object({ q: z.string().trim().max(60) });

export async function GET(request: Request) {
  const no = blocked(request) ?? signedOut(request) ?? limited(request, "search", 90);
  if (no) return no;
  const p = Query.safeParse({ q: new URL(request.url).searchParams.get("q") ?? "" });
  if (!p.success) return invalid("That search is too long.");
  if (!p.data.q) return ok({ results: [], missing: [] });
  try { return ok(await search(p.data.q, isOwner(sessionOf(request)))); } catch (err) { return failed(err); }
}
