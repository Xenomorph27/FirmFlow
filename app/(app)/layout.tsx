import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { Nav } from "@/components/Nav";
import { AssistantDrawer } from "@/components/AssistantDrawer";
import { HOSTED } from "@/lib/db";

/** Everything except /login: requires a signed-in user. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <div className="app-shell flex min-h-screen flex-col">
      <Nav user={user} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:py-14">{children}</main>
      <footer className="bg-slate-900 text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-xs">
          <span>
            <span className="font-bold text-white">FirmFlow</span> by LambTech · {HOSTED ? "hosted demo: changes reset when the server restarts" : "running locally on this PC"}
          </span>
          <span>Demo data. Don&apos;t upload real client documents yet.</span>
        </div>
      </footer>
      <AssistantDrawer />
    </div>
  );
}
