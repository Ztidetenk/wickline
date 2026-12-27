import { cookies } from "next/headers";
import { HomeLoader } from "@/components/home/HomeLoader";
import { SESSION, accountsOn, isOwner, readSession } from "./api/account/session";

export default async function Page() {
  // Reading cookies also means this page is made per visit, so its scripts carry that visit's security code. See src/proxy.ts.
  const session = readSession((await cookies()).get(SESSION)?.value);
  return <HomeLoader signIn={accountsOn() && !session} india={isOwner(session)} />;
}
