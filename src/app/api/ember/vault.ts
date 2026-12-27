import { z } from "zod";
import { readCookie, setCookie, unseal } from "../sealed";

/**
 * A visitor's own key lives in their browser as a cookie that page scripts can't read, encrypted with a secret only this server
 * has. The server opens it for the length of one request. It is never written to disk, logged, or sent back to the page.
 */
const NAME = "ember_key";
const DAYS = 90;
const HeldSchema = z.object({
  provider: z.string().max(20), key: z.string().min(8).max(400), model: z.string().min(1).max(200), vision: z.boolean(),
  /** What this model turned out to accept when the key was checked. */
  tools: z.boolean(), limit: z.enum(["max_tokens", "max_completion_tokens"]),
});
export type Held = z.infer<typeof HeldSchema>;
export { NoSecretError, ready } from "../sealed";

/** The visitor's key, or null if they haven't added one or the cookie can't be opened. */
export const held = (request: Request): Held | null => HeldSchema.safeParse(unseal(NAME, readCookie(request, NAME))).data ?? null;

/** The Set-Cookie header that keeps a key, or with null, forgets it. */
export const cookie = (request: Request, value: Held | null) => setCookie(request, NAME, "/api/ember", DAYS, value);
