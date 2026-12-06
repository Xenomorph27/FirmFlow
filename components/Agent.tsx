"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { call } from "@/lib/client";
import type { AgentAction, AgentMessage } from "@/lib/agent";
import { buttonClass, inputClass } from "./ui";

const SUGGESTIONS = [
  "What's overdue, and what falls due in the next two weeks?",
  "Work out Apex Logistics' GSTR-3B for 2026-11 from the books.",
  "Any TDS shortfall for Zenith Supplies in FY 2026-27 Q2?",
  "Zenith's ITC in GSTR-2B is short this month. Raise a ticket for Priya to reconcile it, due in 5 days.",
  "Metro Corp appointed a new director on 2026-12-02. Record it.",
];

const ACTION_STYLE: Record<AgentAction["status"], string> = {
  proposed: "border-indigo-300 bg-indigo-50/80",
  done: "border-emerald-300 bg-emerald-50/80",
  cancelled: "border-slate-200 bg-slate-50 opacity-70",
  failed: "border-rose-300 bg-rose-50/80",
};

export function Agent({ initial, configured, model, compact = false }: { initial: AgentMessage[]; configured: boolean; model: string; compact?: boolean }) {
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, pending]);

  async function send(msg: string) {
    if (!msg.trim() || busy) return;
    setBusy(true);
    setError("");
    setPending(msg);
    setText("");
    try {
      const { message } = await call<{ message: AgentMessage }>("/api/agent", "POST", { message: msg });
      setMessages((m) => [...m, { id: -Date.now(), role: "user", content: msg, created_at: Date.now(), actions: [] }, message]);
    } catch (e) {
      setError((e as Error).message);
      setText(msg);
    } finally {
      setBusy(false);
      setPending("");
    }
  }

  const patchAction = (id: number, patch: Partial<AgentAction>) =>
    setMessages((ms) => ms.map((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, ...patch } : a)) })));

  async function decide(a: AgentAction, action: "confirm" | "cancel") {
    try {
      const r = await call<{ href?: string }>(`/api/agent/actions/${a.id}`, "POST", { action });
      patchAction(a.id, action === "confirm" ? { status: "done", result: r.href ?? "" } : { status: "cancelled" });
    } catch (e) {
      patchAction(a.id, { status: "failed", result: (e as Error).message });
    }
  }

  async function clear() {
    if (!confirm("Start a new conversation? Proposals still waiting will be cancelled.")) return;
    await call("/api/agent", "DELETE");
    setMessages([]);
  }

  return (
    <div className={compact ? "flex min-h-0 flex-1 flex-col" : "overflow-hidden rounded-2xl border border-slate-200 bg-white/90 shadow-sm backdrop-blur"}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
        <p className="text-sm">
          <span className={`mr-2 inline-block size-2 rounded-full align-middle ${configured ? "bg-emerald-500" : "bg-amber-500"}`} />
          {configured ? (
            <>
              Gemini <span className="font-mono text-xs">{model}</span>
            </>
          ) : (
            "Gemini isn't set up yet"
          )}
        </p>
        {messages.length > 0 && (
          <button onClick={clear} className="text-sm font-semibold text-slate-600 hover:text-slate-900">
            New conversation
          </button>
        )}
      </div>

      <div ref={box} className={`${compact ? "min-h-0 flex-1" : "max-h-[62vh] min-h-72"} space-y-4 overflow-y-auto px-5 py-5`} aria-live="polite">
        {messages.length === 0 && !pending && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Ask about deadlines, figures in the firm&apos;s books, or what to do next. For example:</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((sug) => (
                <button
                  key={sug}
                  disabled={!configured}
                  onClick={() => send(sug)}
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-left text-sm text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:opacity-50"
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
            <div className={m.role === "user" ? "max-w-[85%] rounded-2xl rounded-br-md bg-slate-900 px-4 py-2.5 text-white" : "max-w-[92%] space-y-3"}>
              <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
              {m.actions.map((a) => (
                <div key={a.id} className={`rounded-xl border px-4 py-3 ${ACTION_STYLE[a.status]}`}>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                    {a.status === "proposed" ? "Proposed · waiting for you" : a.status === "done" ? "Done" : a.status === "cancelled" ? "Cancelled" : "Didn't go through"}
                  </p>
                  <p className="mt-1 font-semibold text-slate-900">{a.summary}</p>
                  {a.status === "failed" && <p className="mt-1 text-sm text-rose-800">{a.result}</p>}
                  {a.status === "done" && a.result && (
                    <Link href={a.result} className="mt-1 inline-block text-sm font-semibold text-indigo-700 hover:underline">
                      Open →
                    </Link>
                  )}
                  {a.status === "proposed" && (
                    <div className="mt-2.5 flex gap-2">
                      <button onClick={() => decide(a, "confirm")} className={`${buttonClass.green} !px-3 !py-1.5 text-xs`}>
                        Confirm
                      </button>
                      <button onClick={() => decide(a, "cancel")} className={`${buttonClass.ghost} !px-3 !py-1.5 text-xs`}>
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        {pending && (
          <>
            <div className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-slate-900 px-4 py-2.5 text-white">{pending}</p>
            </div>
            <p className="animate-pulse text-sm text-slate-500">Checking FirmFlow and the firm&apos;s books…</p>
          </>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
        className="border-t border-slate-100 p-4"
      >
        {error && (
          <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <textarea
            aria-label="Message"
            rows={2}
            value={text}
            disabled={!configured}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
            placeholder={configured ? "Ask or instruct… (Enter to send, Shift+Enter for a new line)" : "Add GEMINI_API_KEY to .env.local to use the agent"}
            className={`${inputClass} !mt-0 resize-none`}
          />
          <button disabled={busy || !configured || !text.trim()} className={`${buttonClass.primary} self-stretch`}>
            {busy ? "Working…" : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
