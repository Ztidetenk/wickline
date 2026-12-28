import { z } from "zod";

/** The rules for an email address and a new password. Shared by the form and the server; holds no secrets. */
export const EmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const MIN_PASSWORD = 10;
export const NewPasswordSchema = z.string().min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`).max(128, "Use at most 128 characters.")
  .refine((p) => new Set(p.toLowerCase()).size >= 5 && !/^(?:password|qwerty|letmein|welcome|iloveyou|12345678)[^a-z]*$/i.test(p), "That password is too easy to guess.");

export interface Account { on: boolean; email: string | null; google?: boolean }
type Ask = { action: "signin" | "signup"; email: string; password: string } | { action: "reset"; email: string } | { action: "delete"; password?: string } | { action: "google" };

/** Gives up after 30 seconds, so a dropped phone connection shows a message instead of waiting for ever. */
export async function askAccount(body: Ask): Promise<{ error?: string; sent?: boolean; email?: string | null; go?: string }> {
  try {
    const res = await fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    return await res.json();
  } catch { return { error: "Wickline's server can't be reached. Check your connection and try again." }; }
}
export const signOut = () => fetch("/api/account", { method: "DELETE" }).catch(() => null);

let asking: Promise<Account | null> | null = null;
/** Who is signed in, or null if the server didn't answer. Asks once however many callers there are. */
export const whoAmI = () => (asking ??= fetch("/api/account", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<Account>) : null), () => null).finally(() => { asking = null; }));

/** Like fetch, but renews the session once if it has run out, and goes to the sign-in page if that is no longer possible. */
export async function signedFetch(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status !== 401) return res;
  const who = await whoAmI();
  if (who?.on && !who.email && location.pathname !== "/") location.assign("/signin");
  return who?.email ? fetch(url, init) : res;
}
