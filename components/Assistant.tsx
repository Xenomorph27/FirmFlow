"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { call } from "@/lib/client";
import { fmtTime, inr } from "@/lib/format";
import type { DocumentRow } from "@/lib/documents";
import type { AnswerMeta } from "@/lib/docs/answer";
import { Badge, buttonClass } from "./ui";
import { DocStatus } from "./engagement";
import ShinyText from "./reactbits/ShinyText";
import { SamplePicker, sampleQuestions } from "./SamplePicker";

type Msg = { id: number | string; role: "user" | "assistant"; content: string; meta: Partial<AnswerMeta>; created_at: number };
type PagePreview = { page_no: number; text: string; filename: string; items: { kind: string; label: string; amount: number }[] };

const SUGGESTIONS = [
  "What is the total gain or loss?",
  "What is the grand total?",
  "What are the total charges?",
  "Who are the parties or directors named?",
];

export function Assistant({
  initialDocs,
  engagements,
  initialDocId,
  status,
  gemini,
}: {
  initialDocs: DocumentRow[];
  engagements: { id: number; title: string; client: string }[];
  initialDocId: number | null;
  status: { ok: boolean; engine: string; detail: string; calm?: boolean };
  gemini: { configured: boolean; model: string };
}) {
  const [docs, setDocs] = useState(initialDocs);
  const [docId, setDocId] = useState<number | null>(initialDocId);
  const [target, setTarget] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshDocs = useCallback(async () => {
    const { documents } = await call<{ documents: DocumentRow[] }>("/api/documents", "GET");
    setDocs(documents);
    return documents;
  }, []);

  const busyIndexing = docs.some((d) => d.status === "queued" || d.status === "indexing");
  useEffect(() => {
    if (!busyIndexing) return;
    const t = setInterval(refreshDocs, 3000);
    return () => clearInterval(t);
  }, [busyIndexing, refreshDocs]);

  async function upload(file: File) {
    setUploading(true);
    setUploadError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (target) fd.append("engagementId", target);
      const { id } = await call<{ id: number }>("/api/documents", "POST", fd);
      await refreshDocs();
      setDocId(id);
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const doc = docs.find((d) => d.id === docId) ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
      {/* Left: files */}
      <aside className="space-y-4">
        <div
          className={`rounded-2xl border px-4 py-3 text-sm ${
            status.ok ? "border-emerald-300 bg-emerald-50" : status.calm ? "border-slate-200 bg-white" : "border-rose-300 bg-rose-50"
          }`}
        >
          <p className={`flex items-center gap-2 font-bold ${status.ok ? "text-emerald-800" : status.calm ? "text-slate-800" : "text-rose-800"}`}>
            <span className={`size-2 rounded-full ${status.ok ? "pulse-dot bg-emerald-500" : status.calm ? "bg-slate-400" : "bg-rose-500"}`} />
            {status.engine}
          </p>
          <p className={`mt-1 ${status.ok ? "text-emerald-900" : status.calm ? "text-slate-600" : "text-rose-900"}`}>{status.detail}</p>
        </div>

        {/* Gemini: the other engine, for testing with a PDF (stateless, so it also works on the hosted demo). */}
        <div className={`rounded-2xl border px-4 py-3 text-sm ${gemini.configured ? "border-indigo-200 bg-indigo-50/70" : "border-slate-200 bg-white"}`}>
          <p className={`flex items-center gap-2 font-bold ${gemini.configured ? "text-indigo-900" : "text-slate-800"}`}>
            <span className={`size-2 rounded-full ${gemini.configured ? "bg-indigo-500" : "bg-slate-400"}`} />
            Gemini <span className="font-mono text-xs font-normal">{gemini.model}</span>
          </p>
          <p className={`mt-1 ${gemini.configured ? "text-indigo-950/80" : "text-slate-600"}`}>
            {gemini.configured
              ? "For testing: attach a PDF and ask Gemini about it. Its text is sent to Google; figures it lists are added up by FirmFlow's code."
              : "Not set up yet: add GEMINI_API_KEY to use it."}
          </p>
          {gemini.configured && (
            <a href="/assistant?mode=firm" className="mt-2 inline-block font-semibold text-indigo-700 hover:underline">
              Ask a PDF with Gemini →
            </a>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <label className="block text-sm font-medium">
            Save upload to
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="">My files (only you)</option>
              {engagements.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} · {e.client}
                </option>
              ))}
            </select>
          </label>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.xlsx,.docx,.csv,.txt,.md"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) upload(f);
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) upload(f);
            }}
            disabled={uploading}
            className="mt-3 flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-center transition hover:border-indigo-400 hover:bg-indigo-50/40 disabled:opacity-60"
          >
            <span className="text-2xl" aria-hidden>
              ⇪
            </span>
            <span className="font-bold">{uploading ? "Uploading and splitting pages…" : "Drop a file or click to upload"}</span>
            <span className="text-xs text-slate-500">PDF (digital), Excel, Word, CSV, text · up to 25 MB</span>
          </button>
          <div className="mt-3 text-sm text-slate-500">
            No file handy? <SamplePicker align="left" disabled={uploading} onPick={upload} />
          </div>
          {uploadError && (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {uploadError}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <p className="border-b border-slate-100 px-4 py-3 font-bold">Your documents</p>
          {docs.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">No documents yet.</p>
          ) : (
            <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
              {docs.map((d) => (
                <li key={d.id}>
                  <button
                    onClick={() => setDocId(d.id)}
                    aria-current={d.id === docId ? "true" : undefined}
                    className={`w-full px-4 py-3 text-left transition-colors ${
                      d.id === docId ? "bg-indigo-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <span className="block truncate text-sm font-semibold">{d.filename}</span>
                    <span className="mt-1 flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-slate-500">{d.engagement_title ?? (d.ticket_title ? `Ticket: ${d.ticket_title}` : "My files")}</span>
                      <DocStatus doc={d} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Right: chat */}
      {doc ? (
        <Chat key={doc.id} doc={doc} onDeleted={async () => {
          const left = await refreshDocs();
          setDocId(left[0]?.id ?? null);
        }} />
      ) : (
        <div className="grid min-h-[30rem] place-items-center rounded-3xl bg-slate-900 p-10 text-center text-slate-300">
          <div>
            <ShinyText text="Upload a document to start" color="#94a3b8" shineColor="#ffffff" speed={3} className="text-xl font-bold" />
            <p className="mt-3 max-w-sm text-sm text-slate-400">
              Try the sample in the project&apos;s <span className="font-mono">samples</span> folder: a 20-page trading statement with a known total.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Chat({ doc, onDeleted }: { doc: DocumentRow; onDeleted: () => void }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<PagePreview | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0); // local ids for messages added in this session
  const ready = doc.status === "ready";

  useEffect(() => {
    call<{ messages: Msg[] }>(`/api/documents/${doc.id}/ask`, "GET")
      .then((r) => setMessages(r.messages))
      .catch(() => setMessages([]));
  }, [doc.id]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, asking]);

  async function ask(q: string) {
    if (!q.trim() || asking) return;
    setAsking(true);
    setError("");
    const n = ++seq.current;
    const pending: Msg = { id: `p${n}`, role: "user", content: q, meta: {}, created_at: 0 };
    setMessages((m) => [...m, pending]);
    setQuestion("");
    try {
      const r = await call<{ answer: string; meta: AnswerMeta }>(`/api/documents/${doc.id}/ask`, "POST", { question: q });
      setMessages((m) => [...m, { id: `a${n}`, role: "assistant", content: r.answer, meta: r.meta, created_at: 0 }]);
    } catch (e) {
      setError((e as Error).message);
      setMessages((m) => m.filter((x) => x.id !== pending.id));
      setQuestion(q);
    } finally {
      setAsking(false);
    }
  }

  async function openPage(n: number) {
    try {
      setPreview(await call<PagePreview>(`/api/documents/${doc.id}/pages?n=${n}`, "GET"));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const progress = doc.page_count ? Math.round(((doc.pages_done + doc.pages_failed) / doc.page_count) * 100) : 0;

  return (
    <section className="flex min-h-[34rem] flex-col overflow-hidden rounded-3xl bg-slate-900 text-slate-100 shadow-2xl shadow-slate-900/20">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-6 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold text-white">{doc.filename}</h2>
          <p className="text-xs text-slate-400">
            {doc.page_count} page{doc.page_count === 1 ? "" : "s"} · {doc.engagement_title ?? (doc.ticket_title ? `Ticket: ${doc.ticket_title}` : "My files")} · uploaded {fmtTime(doc.created_at)}
            {doc.status === "ready" && doc.pages_layout > 0 && ` · ${doc.pages_layout} page${doc.pages_layout === 1 ? "" : "s"} read by learned layout, the rest by the model`}
          </p>
        </div>
        <a href={`/api/documents/${doc.id}/file`} className="text-sm font-semibold text-indigo-300 hover:underline">
          Download
        </a>
        <button
          onClick={async () => {
            if (!confirm(`Delete "${doc.filename}" and its conversation? This can't be undone.`)) return;
            try {
              await call(`/api/documents/${doc.id}`, "DELETE");
              onDeleted();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
          className="text-sm font-semibold text-rose-300 hover:underline"
        >
          Delete
        </button>
      </header>

      {!ready && (
        <div className="border-b border-slate-800 px-6 py-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-white">
              {doc.status === "failed"
                ? "Reading failed"
                : doc.error
                  ? "Paused"
                  : `Reading page ${Math.min(doc.pages_done + doc.pages_failed + 1, doc.page_count)} of ${doc.page_count}…`}
            </span>
            <span className="font-mono text-slate-400">{progress}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-indigo-500 transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-400">
            {doc.error
              ? doc.error
              : "The local model reads the first two pages properly (1-3 minutes each on this PC) and learns the layout; later pages with the same layout take seconds. Pages that don't fit go back to the model. You can leave this page; it carries on in the background."}
          </p>
        </div>
      )}

      <div ref={listRef} className="flex-1 space-y-5 overflow-y-auto px-6 py-6" aria-live="polite">
        {messages.length === 0 && (
          <div className="py-6 text-center">
            <p className="text-slate-300">{ready ? "Ask anything about this document." : "You can ask once reading finishes."}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {(doc.sample && sampleQuestions(doc.filename).length ? sampleQuestions(doc.filename) : SUGGESTIONS).map((s) => (
                <button
                  key={s}
                  disabled={!ready || asking}
                  onClick={() => ask(s)}
                  className="rounded-full border border-slate-700 px-3.5 py-1.5 text-sm text-slate-200 transition hover:border-indigo-400 hover:bg-indigo-500/10 disabled:opacity-40"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-2.5 text-white">{m.content}</p>
            </div>
          ) : (
            <AnswerBubble key={m.id} msg={m} onOpenPage={openPage} />
          ),
        )}
        {asking && (
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <span className="flex gap-1" aria-hidden>
              <span className="pulse-dot size-2 rounded-full bg-indigo-400" />
              <span className="pulse-dot size-2 rounded-full bg-indigo-400 [animation-delay:0.2s]" />
              <span className="pulse-dot size-2 rounded-full bg-indigo-400 [animation-delay:0.4s]" />
            </span>
            Working it out from the document…
          </div>
        )}
      </div>

      {error && <p role="alert" className="mx-6 mb-3 rounded-lg bg-rose-500/15 px-3.5 py-2.5 text-sm text-rose-200">{error}</p>}

      <form
        className="flex gap-2 border-t border-slate-800 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="q" className="sr-only">
          Question
        </label>
        <input
          id="q"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={!ready}
          maxLength={1000}
          placeholder={ready ? "e.g. What is the net gain after charges?" : "Waiting for the document to be read…"}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950/60 px-4 py-3 text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 disabled:opacity-50"
        />
        <button disabled={!ready || asking || !question.trim()} className={buttonClass.primary}>
          Ask
        </button>
      </form>

      {preview && <PageModal preview={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}

function AnswerBubble({ msg, onOpenPage }: { msg: Msg; onOpenPage: (n: number) => void }) {
  const { sources = [], found } = msg.meta;
  return (
    <div className="max-w-[92%] space-y-3">
      <div className={`rounded-2xl rounded-tl-sm px-4 py-3 ${found === false ? "border border-amber-500/40 bg-amber-500/10" : "bg-slate-800"}`}>
        <RichText text={msg.content} onOpenPage={onOpenPage} />      </div>
      {sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-400">Sources:</span>
          {sources.slice(0, 30).map((p) => (
            <button
              key={p}
              onClick={() => onOpenPage(p)}
              className="rounded-md border border-slate-700 px-2 py-0.5 font-mono text-xs text-indigo-200 transition hover:border-indigo-400 hover:bg-indigo-500/10"
            >
              p. {p}
            </button>
          ))}
          {sources.length > 30 && <span className="text-xs text-slate-400">+{sources.length - 30} more</span>}
        </div>
      )}
    </div>
  );
}

/** Minimal formatting: paragraphs, "- " bullets, **bold**, and clickable [p. N] citations. */
function RichText({ text, onOpenPage }: { text: string; onOpenPage: (n: number) => void }) {
  const inline = (s: string, key: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*|\[pp?\.\s*\d+(?:\s*[-–]\s*\d+)?\])/g).map((part, i) => {
      const k = `${key}-${i}`;
      if (/^\*\*.+\*\*$/.test(part)) return <strong key={k} className="text-white">{part.slice(2, -2)}</strong>;
      const cite = part.match(/^\[pp?\.\s*(\d+)/);
      if (cite)
        return (
          <button key={k} onClick={() => onOpenPage(Number(cite[1]))} className="mx-0.5 rounded bg-indigo-500/20 px-1 font-mono text-xs text-indigo-200 hover:bg-indigo-500/40">
            {part.slice(1, -1)}
          </button>
        );
      return <span key={k}>{part}</span>;
    });
  const lines = text.split("\n").filter((l) => l.trim());
  return (
    <div className="space-y-1.5 text-[0.95rem] leading-relaxed text-slate-100">
      {lines.map((l, i) =>
        /^\s*[-*•]\s+/.test(l) ? (
          <p key={i} className="flex gap-2 pl-1">
            <span className="text-indigo-300" aria-hidden>•</span>
            <span>{inline(l.replace(/^\s*[-*•]\s+/, ""), `l${i}`)}</span>
          </p>
        ) : (
          <p key={i}>{inline(l.replace(/^#+\s*/, ""), `l${i}`)}</p>
        ),
      )}
    </div>
  );
}

function PageModal({ preview, onClose }: { preview: PagePreview; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="page-title">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white text-slate-900 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <h3 id="page-title" className="font-bold">
            {preview.filename} · page {preview.page_no}
          </h3>
          <button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        <div className="grid flex-1 gap-0 overflow-hidden md:grid-cols-[1.4fr_1fr]">
          <pre className="overflow-auto whitespace-pre-wrap bg-slate-50 p-5 font-mono text-xs leading-relaxed text-slate-800">{preview.text || "(empty page)"}</pre>
          <div className="overflow-auto border-t border-slate-200 p-5 md:border-l md:border-t-0">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Figures read from this page</p>
            {preview.items.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">None.</p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-sm">
                {preview.items.map((it, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate">{it.label}</span>
                      <span className="font-mono text-[10px] uppercase text-slate-500">{it.kind.replace("_", " ")}</span>
                    </span>
                    <span className={`shrink-0 font-mono ${it.amount < 0 ? "text-rose-700" : ""}`}>{inr(it.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Badge tone="slate">Check against the original before relying on it</Badge>
          </div>
        </div>
      </div>
    </div>
  );
}
