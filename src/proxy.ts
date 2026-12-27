import { NextResponse, type NextRequest } from "next/server";

/** Every outside service the browser itself talks to. All are public price feeds, called without a key. */
const FEEDS = [
  "https://api.binance.com", "https://data-api.binance.vision", "https://fapi.binance.com", "https://api.frankfurter.dev",
  "wss://stream.binance.com:9443", "wss://fstream.binance.com",
];
/** Allows one exact style, and nothing else: the one the chart library adds for the TradingView credit its licence asks for. */
const CHART_CREDIT = "'sha256-3pRED1tOXas1FXFoPb9TGCjmYe9XQsmO9OV23khV2nY='";
const dev = process.env.NODE_ENV === "development";

/** Gives each page view its own one-time code, so only scripts and styles this server wrote can run. */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const policy = [
    "default-src 'self'",
    // React needs eval for its error overlay while developing. Published builds never allow it.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}' ${CHART_CREDIT}`}`,
    `connect-src 'self' ${FEEDS.join(" ")}${dev ? " ws:" : ""}`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(process.env.VERCEL ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = { matcher: [{ source: "/((?!api|_next/static|_next/image|icon.svg|favicon.ico).*)" }] };
