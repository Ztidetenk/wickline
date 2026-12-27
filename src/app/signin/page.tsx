import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignInLoader } from "@/components/account/SignInLoader";
import { SESSION, accountsOn, readSession } from "../api/account/session";
import { googleOn } from "../api/account/google/trip";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: `Sign in to ${BRAND}` };

export default async function Page() {
  // Reading cookies also means this page is made per visit, so its scripts carry that visit's security code. See src/proxy.ts.
  const session = readSession((await cookies()).get(SESSION)?.value);
  if (accountsOn() && session) redirect("/terminal");
  return <SignInLoader on={accountsOn()} google={await googleOn()} />;
}
