import { limited, wrongHost } from "../../guard";
import { AuthError, finishGoogle, lookup } from "../firebase";
import { accountsOn, newSession, sessionCookie } from "../session";
import { callback, forgetTrip, tripOf } from "./trip";

/** Every answer is a move to another page. The address Google used holds a one-time code, so it is never stored or passed on. */
const go = (request: Request, to: string, ...set: string[]) => {
  const headers = new Headers({ Location: to, "Cache-Control": "no-store" });
  for (const c of [forgetTrip(request), ...set]) headers.append("Set-Cookie", c);
  return new Response(null, { status: 303, headers });
};

/**
 * Where Google sends people back to. The request comes from Google's site, so the usual "only our own pages" check can't apply.
 * The sealed cookie takes its place: it proves this same browser started the trip in the last few minutes.
 */
export async function GET(request: Request) {
  const no = wrongHost(request) ?? limited(request, "google-back", 20, 900);
  if (no) return no;
  const trip = tripOf(request);
  const { search, searchParams } = new URL(request.url);
  if (!accountsOn() || !trip || search.length > 4000) return go(request, "/signin?google=again");
  if (searchParams.get("error") === "access_denied") return go(request, "/signin");
  if (!searchParams.get("code")) return go(request, "/signin?google=failed");
  try {
    const t = await finishGoogle(callback(request) + search, trip);
    // Google hasn't confirmed this address, and someone already has an account with it. Only their password can prove it's them.
    if (t.needConfirmation || !t.idToken || !t.refreshToken) return go(request, "/signin?google=password");
    const user = await lookup(t.idToken);
    if (user.disabled || !user.emailVerified) return go(request, "/signin?google=unconfirmed");
    return go(request, "/terminal", sessionCookie(request, newSession({ uid: user.localId, email: user.email, refresh: t.refreshToken, google: true })));
  } catch (err) {
    console.error("Google sign-in:", err instanceof AuthError ? err.detail : err instanceof Error ? err.name : "unknown error");
    return go(request, "/signin?google=failed");
  }
}
