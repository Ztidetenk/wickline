import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { AI_NAME, BRAND, TAGLINE } from "@/lib/brand";

export const metadata: Metadata = {
  title: `${BRAND}: ${TAGLINE}`,
  description: `A charting terminal for crypto and stocks with ${AI_NAME}, a copilot that marks key levels, and paper trading.`,
  // Shared by link for now. Take this out when Wickline launches.
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#0D0F13", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html data-scroll-behavior="smooth" lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
