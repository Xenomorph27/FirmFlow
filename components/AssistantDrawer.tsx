"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { call } from "@/lib/client";
import type { AgentMessage } from "@/lib/agent";
import { Agent } from "./Agent";

type State = { messages: AgentMessage[]; configured: boolean; model: string };

/** The AI Assistant from any screen: a button bottom-right opens the firm-data chat in a slide-over. */
export function AssistantDrawer() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let live = true;
    call<State>("/api/agent", "GET")
      .then((s) => live && setState(s))
      .catch((e) => live && setError((e as Error).message));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Close when navigating; the full page has the same chat.
  useEffect(() => setOpen(false), [pathname]);
  if (pathname.startsWith("/assistant")) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-slate-900/25 transition hover:bg-slate-800 print:hidden"
      >
        <span className="grid size-5 place-items-center rounded-full bg-gradient-to-br from-indigo-400 to-fuchsia-400 text-[10px]" aria-hidden>
          ✦
        </span>
        Ask AI
      </button>
      {open && (
        <div className="fixed inset-0 z-50 print:hidden" role="dialog" aria-modal="true" aria-label="AI Assistant">
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <p className="font-bold">AI Assistant</p>
                <p className="text-xs text-slate-500">Clients, filings and the firm&apos;s books. Nothing changes until you confirm.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100">
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden>
                  <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            {error ? (
              <p className="m-5 rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>
            ) : state ? (
              <Agent initial={state.messages} configured={state.configured} model={state.model} compact />
            ) : (
              <p className="m-5 animate-pulse text-sm text-slate-500">Loading…</p>
            )}
            <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Need an answer from an uploaded document, with the pages it came from?{" "}
              <Link href="/assistant?mode=documents" className="font-semibold text-indigo-700 hover:underline">
                Ask a document →
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
