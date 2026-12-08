"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { call } from "@/lib/client";
import type { AgentAction, AgentMessage } from "@/lib/agent";
import { buttonClass, inputClass } from "./ui";
import { SamplePicker, sampleQuestions } from "./SamplePicker";

const SUGGESTIONS = [
  "What's overdue, and what falls due in the next two weeks?",
  "Work out Apex Logistics' GSTR-3B for 2026-11 from the books.",
  "Any TDS shortfall for Zenith Supplies in FY 2026-27 Q2?",
  "Zenith's ITC in GSTR-2B is short this month. Raise a ticket for Janvi to reconcile it, due in 5 days.",
  "Metro Corp appointed a new director on 2026-12-02. Record it.",
];

const PDF_SUGGESTIONS = ["Summarise this PDF in five lines.", "What is the total gain or loss?", "What are the total charges?", "Which dates and parties does it mention?"];

type Pdf = { name: string; pages: string[]; truncated: boolean };

/** 1, 2, 3, 5, 7, 8 → "1–3, 5, 7–8" */
const ranges = (pages: number[]) =>
  pages
    .reduce<[number, number][]>((out, p) => {
      const last = out[out.length - 1];
      if (last && p === last[1] + 1) last[1] = p;
      else out.push([p, p]);
      return out;
    }, [])
    .map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`))
    .join(", ");
/** A message as shown here; PDF questions and answers live only in this browser tab (nothing is stored). */
type Msg = AgentMessage & { pdf?: string; note?: string };

const ACTION_STYLE: Record<AgentAction["status"], string> = {
  proposed: "border-indigo-300 bg-indigo-50/80",
  done: "border-emerald-300 bg-emerald-50/80",
  cancelled: "border-slate-200 bg-slate-50 opacity-70",
  failed: "border-rose-300 bg-rose-50/80",
};

export function Agent({ initial, configured, model, compact = false }: { initial: AgentMessage[]; configured: boolean; model: string; compact?: boolean }) {
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [attaching, setAttaching] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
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
      if (pdf) {
        // Earlier questions about this same PDF give Gemini the context for follow-ups.
        const history: { q: string; a: string }[] = [];
        messages.forEach((m, i) => {
          const next = messages[i + 1];
          if (m.role === "user" && m.pdf === pdf.name && next?.role === "model") history.push({ q: m.content, a: next.content });
        });
        const r = await call<{ answer: string; computed: { operation: string; value: number; count: number; pages: number[] } | null }>(
          "/api/assistant/pdf/ask",
          "POST",
          { ...pdf, question: msg, history },
        );
        const t = Date.now();
        const note = r.computed
          ? `${r.computed.operation === "sum" ? "Added up" : "Counted"} by FirmFlow's code from ${r.computed.count} figure${r.computed.count === 1 ? "" : "s"} Gemini read off ${
              r.computed.pages.length ? `page${r.computed.pages.length === 1 ? "" : "s"} ${ranges(r.computed.pages)}` : "the PDF"
            }.`
          : undefined;
        setMessages((m) => [
          ...m,
          { id: -t, role: "user", content: msg, created_at: t, actions: [], pdf: pdf.name },
          { id: -t - 1, role: "model", content: r.answer, created_at: t + 1, actions: [], pdf: pdf.name, note },
        ]);
        return;
      }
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

  async function attach(file: File | undefined) {
    if (!file) return;
    setAttaching(true);
    setError("");
    try {
      const f = new FormData();
      f.append("file", file);
      const res = await fetch("/api/assistant/pdf", { method: "POST", body: f });
      const data = (await res.json().catch(() => ({}))) as Pdf & { error?: string };
      if (!res.ok) throw new Error(data.error || "Couldn't read that PDF.");
      setPdf({ name: data.name, pages: data.pages, truncated: data.truncated });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAttaching(false);
      if (fileInput.current) fileInput.current.value = "";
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

      <div className="border-b border-slate-100 bg-indigo-50/60 px-5 py-2.5 text-xs leading-relaxed text-indigo-950">
        <b>For testing:</b> attach a PDF and ask questions about it. Once the firm&apos;s database is integrated, any question, task or
        function on that database can be done from this assistant.{" "}
        {configured && (
          <>
            No PDF handy?{" "}
            <SamplePicker pdfOnly align="left" label="Use a sample PDF" disabled={attaching || busy} onPick={attach} />
          </>
        )}
      </div>

      <div ref={box} className={`${compact ? "min-h-0 flex-1" : "max-h-[62vh] min-h-72"} space-y-4 overflow-y-auto px-5 py-5`} aria-live="polite">
        {pdf && !pending && !messages.some((m) => m.pdf === pdf.name) && (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Ask about <b>{pdf.name}</b>. For example:
            </p>
            <div className="flex flex-wrap gap-2">
              {(sampleQuestions(pdf.name).length ? [...sampleQuestions(pdf.name), PDF_SUGGESTIONS[0]] : PDF_SUGGESTIONS).map((sug) => (
                <button
                  key={sug}
                  onClick={() => send(sug)}
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-left text-sm text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50"
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.length === 0 && !pending && !pdf && (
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
              {m.pdf && m.role === "user" && <p className="mb-1 text-[11px] font-semibold text-slate-300">About {m.pdf}</p>}
              <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
              {m.note && <p className="text-xs font-semibold text-emerald-700">✓ {m.note}</p>}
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
            <p className="animate-pulse text-sm text-slate-500">{pdf ? `Reading ${pdf.name} with Gemini…` : "Checking FirmFlow and the firm's books…"}</p>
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
        {pdf && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm">
            <span aria-hidden>📄</span>
            <span className="min-w-0 flex-1">
              <b className="break-all">{pdf.name}</b> · {pdf.pages.length} page{pdf.pages.length === 1 ? "" : "s"}
              {pdf.truncated && " (only the first pages fit)"}
              <span className="block text-xs text-indigo-900/80">Questions now go to Gemini about this PDF; its text is sent to Google.</span>
            </span>
            <button type="button" onClick={() => setPdf(null)} className="text-xs font-semibold text-indigo-800 hover:underline">
              Remove
            </button>
          </div>
        )}
        <div className="flex gap-2">
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => attach(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={!configured || attaching || busy}
            onClick={() => fileInput.current?.click()}
            title="Attach a PDF (up to 4 MB) and ask about it"
            className={`${buttonClass.ghost} self-stretch !px-3`}
          >
            {attaching ? "Reading…" : pdf ? "Change PDF" : "Attach PDF"}
          </button>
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
            placeholder={
              !configured
                ? "Add GEMINI_API_KEY to .env.local to use the agent"
                : pdf
                  ? `Ask about ${pdf.name}… (Enter to send)`
                  : "Ask or instruct… (Enter to send, Shift+Enter for a new line)"
            }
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
