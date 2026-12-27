import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Cookies only this server can read or write. Each is locked to its own name, so one can't be passed off as another. */
export class NoSecretError extends Error {}

let cached: Buffer | null = null;
function secret() {
  if (cached) return cached;
  let raw = process.env.WICKLINE_SECRET?.trim() ?? "";
  if (raw.length < 32) {
    // A hosted copy has nowhere lasting to keep a secret, so it has to be given one. On a computer, make one on first use.
    if (process.env.VERCEL) throw new NoSecretError("WICKLINE_SECRET is not set.");
    const file = join(/*turbopackIgnore: true*/ process.cwd(), ".wickline-secret");
    raw = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
    if (raw.length < 32) { raw = randomBytes(32).toString("base64url"); writeFileSync(file, raw, { mode: 0o600 }); }
  }
  return (cached = createHash("sha256").update(raw).digest());
}
/** Fails early if this copy can't keep a secret. */
export const ready = () => void secret();

export function seal(name: string, data: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(), iv).setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** What was sealed under this name, or null if it is missing, altered, damaged or sealed with an old secret. */
export function unseal(name: string, value: string | undefined): unknown {
  if (!value || value.length > 3800) return null;
  try {
    const raw = Buffer.from(value, "base64url");
    const open = createDecipheriv("aes-256-gcm", secret(), raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(name)).setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([open.update(raw.subarray(28)), open.final()]).toString("utf8"));
  } catch { return null; }
}

export const readCookie = (request: Request, name: string) =>
  request.headers.get("cookie")?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

/** The Set-Cookie header. With null it forgets the cookie. */
export function setCookie(request: Request, name: string, path: string, days: number, data: unknown) {
  // Plain http is only ever used on this computer, where some browsers refuse Secure cookies.
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(request.headers.get("host") ?? "");
  return `${name}=${data ? seal(name, data) : ""}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${data ? Math.round(days * 86_400) : 0}${local ? "" : "; Secure"}`;
}
