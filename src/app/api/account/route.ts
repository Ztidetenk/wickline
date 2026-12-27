import { z } from "zod";
import { EmailSchema, NewPasswordSchema } from "@/lib/account";
import { cookie } from "../ember/vault";
import { blocked, invalid, limited, readJson } from "../guard";
import { ready } from "../sealed";
import { AuthError, lookup, remove, renew, sendConfirm, sendReset, signIn, signUp } from "./firebase";
import { startTrip } from "./google/trip";
import { accountsOn, fresh, justCame, newSession, sessionCookie, sessionOf } from "./session";

/** Extra fields such as "role" or "admin" make a request invalid instead of being quietly accepted. */
const Password = z.string().min(1).max(128);
const Ask = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("signin"), email: EmailSchema, password: Password }),
  z.strictObject({ action: z.literal("signup"), email: EmailSchema, password: NewPasswordSchema }),
  z.strictObject({ action: z.literal("reset"), email: EmailSchema }),
  z.strictObject({ action: z.literal("delete"), password: Password.optional() }),
  z.strictObject({ action: z.literal("google") }),
]);

const reply = (data: unknown, status = 200, ...set: string[]) => {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const c of set) headers.append("Set-Cookie", c);
  return Response.json(data, { status, headers });
};
/** Signing out also forgets the AI key this browser holds, so the next person to sign in here can't spend it. */
const leave = (request: Request) => reply({ email: null }, 200, sessionCookie(request, null), cookie(request, null));
const WRONG = "That email and password don't match.";
const why = (err: unknown) => (err instanceof AuthError ? err.message : "");
const NO_MATCH = /^(?:INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD|INVALID_EMAIL|USER_DISABLED|MISSING_PASSWORD)$/;
const QUARTER = 900, HOUR = 3600;

/** Google's answers that mean the owner's setup is the problem, not the visitor. */
const SETUP = /^(?:API|OPERATION_NOT_ALLOWED|PASSWORD_LOGIN_DISABLED|CONFIGURATION_NOT_FOUND|PROJECT_NOT_FOUND|HTTP_40[13]|Requests|Permission|Identity|Firebase)/;
function trouble(err: unknown) {
  if (why(err) === "TOO_MANY_ATTEMPTS_TRY_LATER" || why(err) === "QUOTA_EXCEEDED") return reply({ error: "Too many attempts. Wait a few minutes, then try again." }, 429);
  console.error("Sign-in service:", err instanceof AuthError ? err.detail : err instanceof Error ? err.name : "unknown error");
  return reply({ error: SETUP.test(why(err)) ? "Email sign-in isn't set up correctly on this copy of Wickline." : "The sign-in service can't be reached. Try again in a moment." }, 503);
}
/** Answers after the same wait whether or not an address has an account, so nobody can find out by timing it. */
async function evenly<T>(work: Promise<T>, ms = 1500) {
  const [done] = await Promise.allSettled([work, new Promise((r) => setTimeout(r, ms))]);
  if (done.status === "rejected") throw done.reason;
  return done.value;
}

/**
 * Creates an account, or helps someone who already has one, because signing up twice is what people do when the first email gets
 * lost. Every path but one ends in an email, so the page's "we've sent a link" is always true. The right password for a confirmed
 * account signs in, exactly as the sign-in form would, and is counted the same way.
 */
async function join(email: string, password: string) {
  try { await sendConfirm((await signUp(email, password)).idToken); return null; } catch (err) { if (why(err) !== "EMAIL_EXISTS") throw err; }
  let t: Awaited<ReturnType<typeof signIn>>;
  try { t = await signIn(email, password); } catch (err) {
    if (!NO_MATCH.test(why(err))) throw err;
    // Choosing a new password through the emailed link also confirms the address.
    await sendReset(email).catch((e) => { if (!/^(?:EMAIL_NOT_FOUND|USER_DISABLED)$/.test(why(e))) throw e; });
    return null;
  }
  const user = await lookup(t.idToken);
  if (!user.emailVerified) { await sendConfirm(t.idToken); return null; }
  return newSession({ uid: user.localId, email: user.email, refresh: t.refreshToken });
}

/** Who is signed in. Also renews the session, which is when a changed password or deleted account ends it. */
export async function GET(request: Request) {
  const no = blocked(request) ?? limited(request, "account", 60);
  if (no) return no;
  if (!accountsOn()) return reply({ on: false, email: null });
  const s = sessionOf(request);
  if (!s) return reply({ on: true, email: null });
  if (fresh(s)) return reply({ on: true, email: s.email, google: !!s.google });
  try {
    const t = await renew(s.refresh);
    const user = await lookup(t.idToken);
    if (user.localId !== s.uid || user.disabled || !user.emailVerified || user.validSince > s.since) throw new AuthError("USER_DISABLED");
    return reply({ on: true, email: user.email, google: !!s.google }, 200, sessionCookie(request, newSession({ uid: user.localId, email: user.email, refresh: t.refreshToken, google: s.google }, s.since)));
  } catch (err) {
    if (/^(?:TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|INVALID_ID_TOKEN|MISSING_REFRESH_TOKEN)$/.test(why(err))) return reply({ on: true, email: null }, 200, sessionCookie(request, null));
    return trouble(err);
  }
}

export async function POST(request: Request) {
  const no = blocked(request) ?? limited(request, "account-try", 30, QUARTER);
  if (no) return no;
  if (!accountsOn()) return reply({ error: "Email sign-in isn't switched on yet." }, 503);
  try { ready(); } catch { return reply({ error: "Email sign-in isn't set up correctly on this copy of Wickline." }, 503); }
  const parsed = Ask.safeParse(await readJson(request, 2000));
  if (!parsed.success) return invalid(parsed.error.issues[0]?.path[0] === "password" ? parsed.error.issues[0].message : "Check the email address and try again.");
  const ask = parsed.data;

  if (ask.action === "signup") {
    // People at home or on one mobile network can share an address, so this leaves room for a family and their retries.
    const full = limited(request, "signup", 12, HOUR) ?? limited(request, "signup-to", 4, HOUR, ask.email) ?? limited(request, "signin-to", 10, QUARTER, ask.email);
    if (full) return full;
    try {
      const s = await evenly(join(ask.email, ask.password), 2500);
      return s ? reply({ email: s.email }, 200, sessionCookie(request, s)) : reply({ sent: true });
    } catch (err) {
      if (/^(?:WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET_REQUIREMENTS)$/.test(why(err))) return invalid("Choose a stronger password.");
      return trouble(err);
    }
  }
  if (ask.action === "google") {
    const full = limited(request, "google", 20, QUARTER);
    if (full) return full;
    try {
      const t = await startTrip(request);
      return reply({ go: t.go }, 200, ...(t.cookie ? [t.cookie] : []));
    } catch (err) { return trouble(err); }
  }
  if (ask.action === "reset") {
    const full = limited(request, "reset", 5, HOUR) ?? limited(request, "reset-to", 3, HOUR, ask.email);
    if (full) return full;
    try {
      await evenly((async () => { try { await sendReset(ask.email); } catch (err) { if (!/^(?:EMAIL_NOT_FOUND|USER_DISABLED)$/.test(why(err))) throw err; } })());
      return reply({ sent: true });
    } catch (err) { return trouble(err); }
  }

  // Signing in, and proving the password again before deleting an account.
  const current = sessionOf(request);
  if (ask.action === "delete" && !current) return reply({ error: "Sign in to use this." }, 401);
  if (ask.action === "delete" && current!.google) {
    if (!justCame(current!)) return reply({ error: "Sign out, sign in with Google again, then delete the account within 10 minutes." }, 403);
    const full = limited(request, "signin", 10, QUARTER);
    if (full) return full;
    try {
      await remove((await renew(current!.refresh)).idToken);
      return leave(request);
    } catch (err) { return trouble(err); }
  }
  if (!ask.password) return invalid("Enter your password.");
  const email = ask.action === "signin" ? ask.email : current!.email;
  const full = limited(request, "signin", 10, QUARTER) ?? limited(request, "signin-to", 10, QUARTER, email);
  if (full) return full;
  try {
    const t = await signIn(email, ask.password);
    if (ask.action === "delete") {
      if (t.localId !== current!.uid) return reply({ error: WRONG }, 401);
      await remove(t.idToken);
      return leave(request);
    }
    const user = await lookup(t.idToken);
    if (!user.emailVerified) {
      // Only someone who knows the password gets here, so this gives nothing away.
      const sent = !limited(request, "confirm-to", 3, HOUR, email) && await sendConfirm(t.idToken).then(() => true, () => false);
      return reply({ error: `Confirm your email first. ${sent ? "A new link is in your inbox." : "Open the link that was sent to your inbox."}` }, 403);
    }
    return reply({ email: user.email }, 200, sessionCookie(request, newSession({ uid: user.localId, email: user.email, refresh: t.refreshToken })));
  } catch (err) {
    if (NO_MATCH.test(why(err))) return reply({ error: WRONG }, 401);
    return trouble(err);
  }
}

export async function DELETE(request: Request) {
  const no = blocked(request) ?? limited(request, "signout", 20);
  if (no) return no;
  return leave(request);
}
