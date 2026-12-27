import { z } from "zod";
import { readCookie, setCookie, unseal } from "../sealed";

/**
 * Who is signed in, kept in an encrypted cookie that page scripts can't read. There is no role in it, because Wickline has none:
 * nobody can become an admin by asking to be one.
 */
export const SESSION = "wickline_session";
const DAYS = 30;
/** Google is asked again after this long, so a changed password or a deleted account ends the session everywhere. */
const FRESH = 3600;

const SessionSchema = z.object({ uid: z.string().min(1).max(200), email: z.string().max(254), refresh: z.string().min(1).max(3000), since: z.number(), checked: z.number(),
  /** Came in through Google, so there may be no password to ask for. */
  google: z.boolean().optional() });
export type Session = z.infer<typeof SessionSchema>;

const now = () => Math.floor(Date.now() / 1000);

/** Google accounts have no password to prove who is at the keyboard, so having just signed in stands in for it. */
export const justCame = (s: Session) => now() - s.since < 600;

/** Email sign-in switches on by itself once the owner has connected Google's free sign-in service. */
export const accountsOn = () => !!process.env.FIREBASE_API_KEY?.trim();

export function readSession(value: string | undefined): Session | null {
  const s = SessionSchema.safeParse(unseal(SESSION, value)).data;
  return s && now() - s.since < DAYS * 86_400 ? s : null;
}
export const sessionOf = (request: Request) => readSession(readCookie(request, SESSION));
export const fresh = (s: Session) => now() - s.checked < FRESH;
export const newSession = (who: Pick<Session, "uid" | "email" | "refresh" | "google">, since = now()): Session => ({ ...who, since, checked: now() });
export const sessionCookie = (request: Request, s: Session | null) => setCookie(request, SESSION, "/", DAYS, s);

/**
 * Whether this is the account of whoever runs this copy, named by email in WICKLINE_OWNER. Indian prices and the owner's AI key are
 * theirs alone. Emails here are confirmed ones, because nobody gets a session without that. On your own computer, without email
 * sign-in, you are the owner. A hosted copy that names nobody has no owner.
 */
export function isOwner(s: Session | null) {
  if (!accountsOn()) return !process.env.VERCEL;
  const owner = process.env.WICKLINE_OWNER?.trim().toLowerCase();
  return !!s && !!owner && s.email.toLowerCase() === owner;
}
/** Stops a request from anyone but the owner. */
export const notOwner = (request: Request) => signedOut(request) ?? (isOwner(sessionOf(request)) ? null
  : Response.json({ error: "Indian prices aren't available on this account." }, { status: 403, headers: { "Cache-Control": "no-store" } }));

/** Stops a request from anyone who isn't signed in. Does nothing until email sign-in is switched on. */
export function signedOut(request: Request) {
  if (!accountsOn()) return null;
  const s = sessionOf(request);
  if (s && fresh(s)) return null;
  return Response.json({ error: "Sign in to use this." }, { status: 401, headers: { "Cache-Control": "no-store" } });
}
