import { z } from "zod";
import { IndiaId } from "@/lib/validate";
import { notOwner } from "../../account/session";
import { blocked, failed, invalid, limited, ok } from "../../guard";
import { quote } from "../upstox";

const Query = z.object({ symbols: z.string().max(2000).transform((s) => [...new Set(s.split(",").filter(Boolean))]).pipe(z.array(IndiaId).max(40)) });

export async function GET(request: Request) {
  const no = blocked(request) ?? notOwner(request) ?? limited(request, "quotes", 60);
  if (no) return no;
  const p = Query.safeParse({ symbols: new URL(request.url).searchParams.get("symbols") ?? "" });
  if (!p.success) return invalid("Unknown symbol.");
  const ids = p.data.symbols;
  const rows = await Promise.allSettled(ids.map(quote));
  const bad = rows.find((r) => r.status === "rejected");
  if (bad && rows.every((r) => r.status === "rejected")) return failed(bad.reason);
  return ok(Object.fromEntries(rows.flatMap((r, i) => (r.status === "fulfilled" && r.value ? [[ids[i], r.value]] : []))));
}
