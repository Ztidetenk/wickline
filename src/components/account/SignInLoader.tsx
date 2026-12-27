"use client";
import dynamic from "next/dynamic";
import { Logo } from "../ui/Logo";

/** The page has a 3D logo, so it is drawn in the browser. */
export const SignInLoader = dynamic(() => import("./SignIn"), {
  ssr: false,
  loading: () => <main className="grid min-h-svh place-items-center"><Logo size={40} className="animate-glow" /></main>,
});
