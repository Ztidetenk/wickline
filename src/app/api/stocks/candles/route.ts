import { z } from "zod";
import { IndiaId, TimeframeSchema } from "@/lib/validate";
import { notOwner } from "../../account/session";
import { blocked, failed, invalid, limited, ok } from "../../guard";
import { candles } from "../upstox";

const Query = z.object({ symbol: IndiaId, tf: TimeframeSchema, since: z.coerce.number().int().min(0).max(1e11) });

/** NSE and BSE bars. With `since`, only bars from that time on, for updating a chart that is already open. */
export async function GET(request: Request) {
  const no = blocked(request) ?? notOwner(request) ?? limited(request, "candles", 90);
  if (no) return no;
  const q = new URL(request.url).searchParams;
  const p = Query.safeParse({ symbol: q.get("symbol"), tf: q.get("tf"), since: q.get("since") ?? 0 });
  if (!p.success) return invalid("Unknown symbol or timeframe.");
  try {
    const data = await candles(p.data.symbol, p.data.tf);
    if (!data) return Response.json({ error: "No such symbol." }, { status: 404 });
    return ok({ ...data, candles: data.candles.filter((c) => c.time >= p.data.since) });
  } catch (err) { return failed(err); }
}
