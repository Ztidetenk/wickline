import { randomBytes } from "node:crypto";
import { z } from "zod";
import { readCookie, setCookie, unseal } from "../../sealed";
import { askGoogle, googleAccepts } from "../firebase";
import { accountsOn } from "../session";

/** A trip to Google and back. Its id is kept in a sealed cookie, and Google's answer only counts for the browser that holds it. */
const TRIP = "wickline_google";
const MINUTES = 10;
const TripSchema = z.object({ id: z.string().length(43), at: z.number() });
const cookie = (request: Request, trip: z.infer<typeof TripSchema> | null) => setCookie(request, TRIP, "/api/account/google", MINUTES / 1440, trip);

export const forgetTrip = (request: Request) => cookie(request, null);
export function tripOf(request: Request) {
  const t = TripSchema.safeParse(unseal(TRIP, readCookie(request, TRIP))).data;
  return t && Date.now() - t.at < MINUTES * 60_000 ? t.id : null;
}

/** The one public address of a hosted copy. Google only sends people back to addresses its owner has listed, so trips start there. */
const HOME = process.env.VERCEL ? process.env.VERCEL_PROJECT_PRODUCTION_URL : undefined;
const base = (request: Request) => (HOME ? `https://${HOME}` : `http://${request.headers.get("host")}`);
export const callback = (request: Request) => `${base(request)}/api/account/google`;

/** Where to send someone who pressed "Continue with Google", and the cookie to give them. */
export async function startTrip(request: Request) {
  if (HOME && request.headers.get("host") !== HOME) return { go: `${base(request)}/signin` };
  const id = randomBytes(32).toString("base64url");
  const { authUri } = await askGoogle(callback(request), id);
  return { go: authUri, cookie: cookie(request, { id, at: Date.now() }) };
}

let known = { on: false, until: 0 };
/** Whether Google sign-in works from start to finish: on in Firebase, and our address on Google's list. The button stays hidden until then. Remembered for a while, to keep the page quick. */
export async function googleOn() {
  if (!accountsOn()) return false;
  if (Date.now() < known.until) return known.on;
  const asked = askGoogle(HOME ? `https://${HOME}/api/account/google` : "http://localhost/api/account/google", "is-it-on").then((a) => googleAccepts(a.authUri)).catch(() => false);
  const on = await Promise.race([asked, new Promise<boolean>((r) => setTimeout(r, 2500, false))]);
  known = { on, until: Date.now() + (on ? 600_000 : 15_000) };
  return on;
}
