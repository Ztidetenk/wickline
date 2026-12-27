import { z } from "zod";

/**
 * Google's Firebase Authentication, called from this server only. It stores the passwords (hashed) and sends the emails, so
 * Wickline never keeps either. Its free plan needs no card and no domain of our own.
 */
// Google's own offline test server. Never used on a hosted copy.
const TEST = process.env.VERCEL ? "" : (process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "");
const at = (host: string) => (TEST ? `http://${TEST}/${host}` : `https://${host}`);

/** `message` is Google's code. `detail` is its whole sentence, for the server log only, without addresses or keys. */
export class AuthError extends Error {
  detail: string;
  constructor(answer: string) {
    super(answer.split(" ")[0]);
    this.detail = answer.replace(/\S+@\S+/g, "[address]").replace(/[\w-]{30,}/g, (m) => (/^[A-Z_]+$/.test(m) ? m : "[hidden]")).slice(0, 200);
  }
}

async function call<T extends z.ZodType>(url: string, body: object, shape: T): Promise<z.infer<T>> {
  const res = await fetch(url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000),
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": process.env.FIREBASE_API_KEY!.trim() }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new AuthError(String((data as { error?: { message?: unknown } } | null)?.error?.message ?? `HTTP_${res.status}`));
  return shape.parse(data);
}
const account = <T extends z.ZodType>(what: string, body: object, shape: T) => call(`${at("identitytoolkit.googleapis.com")}/v1/accounts:${what}`, body, shape);
const Tokens = z.object({ idToken: z.string(), refreshToken: z.string(), localId: z.string() });

export const signUp = (email: string, password: string) => account("signUp", { email, password, returnSecureToken: true }, Tokens);
export const signIn = (email: string, password: string) => account("signInWithPassword", { email, password, returnSecureToken: true }, Tokens);
export const sendConfirm = (idToken: string) => account("sendOobCode", { requestType: "VERIFY_EMAIL", idToken }, z.unknown());
export const sendReset = (email: string) => account("sendOobCode", { requestType: "PASSWORD_RESET", email }, z.unknown());
/** The Google page to send someone to. `trip` comes back with them and has to match, so one person's answer can't be used by another. */
export const askGoogle = (continueUri: string, trip: string) => account("createAuthUri", { providerId: "google.com", authFlowType: "CODE_FLOW", continueUri, sessionId: trip, customParameter: { prompt: "select_account" } },
  z.object({ authUri: z.string().startsWith("https://accounts.google.com/") }));
/** Whether Google would show its sign-in page there. It shows an error instead while our address is missing from the owner's list. */
export async function googleAccepts(authUri: string) {
  if (TEST) return true;
  const res = await fetch(authUri, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(5000) });
  return res.status < 400 && !(res.headers.get("location") ?? "").includes("/oauth/error");
}
/** Firebase checks the answer with Google itself, so nothing in the address is taken on trust. */
export const finishGoogle = (requestUri: string, trip: string) => account("signInWithIdp", { requestUri, sessionId: trip, returnSecureToken: true },
  z.object({ idToken: z.string().optional(), refreshToken: z.string().optional(), needConfirmation: z.boolean().optional() }));
export const remove = (idToken: string) => account("delete", { idToken }, z.unknown());

/** The account behind a token, as Google has it now. */
export async function lookup(idToken: string) {
  const { users } = await account("lookup", { idToken }, z.object({ users: z.array(z.object({ localId: z.string(), email: z.string(), emailVerified: z.boolean().default(false), disabled: z.boolean().default(false),
    /** When the password last changed. Sessions from before that are over. */
    validSince: z.coerce.number().default(0) })).min(1) }));
  return users[0];
}
/** Trades the long-lived token for a new one. Google refuses it once the password changed or the account is gone. */
export async function renew(refreshToken: string) {
  const r = await call(`${at("securetoken.googleapis.com")}/v1/token`, { grant_type: "refresh_token", refresh_token: refreshToken }, z.object({ id_token: z.string(), refresh_token: z.string() }));
  return { idToken: r.id_token, refreshToken: r.refresh_token };
}
