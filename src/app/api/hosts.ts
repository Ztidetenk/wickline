/**
 * Addresses Wickline's own pages may be served from: this computer, the project's public address, and the one named in
 * WICKLINE_HOST. Being on the list grants nothing by itself. Indian prices and the owner's AI key check the account, in session.ts.
 */
export const ALLOWED_HOSTS = new Set(
  ["localhost", "127.0.0.1", "[::1]", process.env.WICKLINE_HOST, process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean),
);
