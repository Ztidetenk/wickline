import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { TerminalLoader } from "@/components/TerminalLoader";
import { SESSION, accountsOn, isOwner, readSession } from "../api/account/session";

export default async function Page() {
  // Reading cookies also means this page is made per visit, so its scripts carry that visit's security code. See src/proxy.ts.
  const session = readSession((await cookies()).get(SESSION)?.value);
  // This only saves a wasted visit. The private routes under /api check the session themselves.
  if (accountsOn() && !session) redirect("/signin");
  return <TerminalLoader india={isOwner(session)} />;
}
