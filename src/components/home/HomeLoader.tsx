"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { allowIndia } from "@/lib/access";
import { BRAND, TAGLINE } from "@/lib/brand";
import { Logo } from "../ui/Logo";

/** The page is 3D and live prices, so it is drawn in the browser. Until then, and without scripts, the name and the way in are here. */
const Home = dynamic<{ signIn: boolean }>(() => import("./Home"), {
  ssr: false,
  loading: () => (
    <main className="home grid min-h-svh place-content-center justify-items-center gap-5 px-6 text-center">
      <Logo size={40} className="animate-glow" />
      <h1 className="sr-only">{BRAND}: {TAGLINE}</h1>
      <Link href="/terminal" className="text-sm text-muted hover:text-fg">Open the terminal</Link>
    </main>
  ),
});

export function HomeLoader({ signIn, india }: { signIn: boolean; india: boolean }) {
  allowIndia(india);
  return <Home signIn={signIn} />;
}
