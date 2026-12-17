import type { ReactNode } from "react";
import { AppHeader } from "@/components/shell/app-header";
import { requirePageActor } from "@/server/http/current-actor";

/** Every page in this group needs a signed-in user; role checks happen per page. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requirePageActor();
  return (
    <>
      <AppHeader actor={actor} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pt-10 pb-24 sm:px-8">{children}</main>
    </>
  );
}
