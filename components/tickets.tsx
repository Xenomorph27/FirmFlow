"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { call } from "@/lib/client";
import { ROLE_LABEL, fmtTime, today } from "@/lib/format";
import type { DocumentRow } from "@/lib/documents";
import { Avatar, Card, CardTitle, Empty, buttonClass, inputClass } from "./ui";
import { DocStatus } from "./engagement";
import { ErrorLine, useAction } from "./useAction";
import { BillingFields, type Terms } from "./billing";
import { SamplePicker } from "./SamplePicker";

type Person = { id: number; name: string; pay_rate?: number };

export function NewTicketForm({
  clients,
  people,
  defaultClient,
}: {
  clients: { id: number; name: string }[];
  people: Person[];
  defaultClient?: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const termsFor = (p?: Person): Terms => ({
    client_billing: "hourly",
    client_amount: 2500,
    worker_basis: p?.pay_rate ? "hourly" : "none",
    worker_amount: p?.pay_rate ?? 0,
  });
  const [terms, setTerms] = useState<Terms>(termsFor(people[0]));
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { id } = await call<{ id: number }>("/api/tickets", "POST", Object.fromEntries(f));
      router.push(`/tickets/${id}`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Client
          <select name="clientId" required defaultValue={defaultClient ?? ""} className={inputClass}>
            <option value="" disabled>
              Choose a client
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Assign to
          <select
            name="assigneeId"
            required
            className={inputClass}
            onChange={(e) => {
              const p = people.find((x) => x.id === Number(e.target.value));
              setTerms((t) => ({ ...t, worker_basis: p?.pay_rate ? "hourly" : "none", worker_amount: p?.pay_rate ?? 0 }));
            }}
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-sm font-medium">
        What needs to be worked out?
        <input name="title" required maxLength={200} placeholder="e.g. Capital gain or loss on FY 2025-26 share portfolio" className={inputClass} />
      </label>
      <label className="block text-sm font-medium">
        Details and data to use
        <textarea
          name="description"
          rows={5}
          maxLength={4000}
          placeholder="What the client asked, which records to use, what the result should look like."
          className={inputClass}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Priority
          <select name="priority" defaultValue="normal" className={inputClass}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </label>
        <label className="block text-sm font-medium">
          Due date
          <input name="dueDate" type="date" required min={today()} className={inputClass} />
        </label>
      </div>
      <div>
        <h2 className="mb-2 text-sm font-bold">Billing</h2>
        <BillingFields value={terms} onChange={setTerms} />
      </div>
      <ErrorLine error={error} />
      <div className="flex justify-end gap-3">
        <button type="button" onClick={() => router.back()} className={buttonClass.ghost}>
          Cancel
        </button>
        <button disabled={busy} className={buttonClass.primary}>
          {busy ? "Raising…" : "Raise ticket"}
        </button>
      </div>
    </form>
  );
}

/** Start / report (assignee) and resolve / reopen (raiser) actions. */
export function TicketActions({
  id,
  status,
  isAssignee,
  canReview,
}: {
  id: number;
  status: string;
  isAssignee: boolean;
  canReview: boolean;
}) {
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<"" | "report" | "reopen">("");
  const [text, setText] = useState("");
  const [minutes, setMinutes] = useState("");
  const act = (action: string, body: object = {}) =>
    run(() => call(`/api/tickets/${id}`, "PATCH", { action, ...body })).then((ok) => {
      if (ok) {
        setMode("");
        setText("");
        setMinutes("");
      }
    });

  const nothing =
    !(isAssignee && ["open", "reopened", "in_progress"].includes(status)) && !(canReview && ["reported", "resolved"].includes(status));
  if (nothing) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {isAssignee && ["open", "reopened"].includes(status) && (
          <button disabled={busy} onClick={() => act("start")} className={buttonClass.ghost}>
            Start work
          </button>
        )}
        {isAssignee && ["open", "reopened", "in_progress"].includes(status) && (
          <button disabled={busy} onClick={() => setMode("report")} className={buttonClass.dark}>
            Report result
          </button>
        )}
        {canReview && status === "reported" && (
          <button disabled={busy} onClick={() => act("resolve")} className={buttonClass.green}>
            ✓ Mark resolved
          </button>
        )}
        {canReview && ["reported", "resolved"].includes(status) && (
          <button disabled={busy} onClick={() => setMode("reopen")} className={buttonClass.red}>
            Reopen
          </button>
        )}
      </div>
      {mode === "report" && (
        <form
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            act("report", { result: text, minutes: Number(minutes || 0) });
          }}
        >
          <label className="block text-sm font-medium">
            Result: what you found, the figures, and where they came from
            <textarea autoFocus required minLength={10} rows={6} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-medium">
              Time spent (minutes)
              <input type="number" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} className={`${inputClass} w-40 font-mono`} />
            </label>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => setMode("")} className={buttonClass.ghost}>
                Cancel
              </button>
              <button disabled={busy} className={buttonClass.primary}>
                Send to reviewer
              </button>
            </div>
          </div>
        </form>
      )}
      {mode === "reopen" && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            act("reopen", { reason: text });
          }}
        >
          <label className="min-w-64 flex-1 text-sm font-medium">
            What still needs doing?
            <input autoFocus required value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
          </label>
          <button type="button" onClick={() => setMode("")} className={buttonClass.ghost}>
            Cancel
          </button>
          <button disabled={busy} className={buttonClass.red}>
            Reopen ticket
          </button>
        </form>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function TicketConversation({
  id,
  userId,
  messages,
}: {
  id: number;
  userId: number;
  messages: { id: number; body: string; created_at: number; user_id: number; name: string; role: string }[];
}) {
  const { busy, error, run } = useAction();
  const [body, setBody] = useState("");
  return (
    <Card>
      <CardTitle aside={<span className="font-mono text-xs text-slate-500">{messages.length} notes</span>}>Notes</CardTitle>
      <div className="max-h-[22rem] space-y-3 overflow-y-auto px-5 py-4">
        {messages.length === 0 && <p className="py-4 text-center text-sm text-slate-500">No notes yet.</p>}
        {messages.map((m) => {
          const mine = m.user_id === userId;
          return (
            <div key={m.id} className={`flex gap-2.5 ${mine ? "flex-row-reverse" : ""}`}>
              <Avatar name={m.name} size="sm" />
              <div className={`max-w-[80%] ${mine ? "text-right" : ""}`}>
                <p className="text-[11px] text-slate-500">
                  <span className="font-bold text-slate-700">{mine ? "You" : m.name}</span> · {ROLE_LABEL[m.role]} · {fmtTime(m.created_at)}
                </p>
                <p
                  className={`mt-1 inline-block whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-left text-sm ${
                    mine ? "rounded-tr-sm bg-indigo-600 text-white" : "rounded-tl-sm bg-slate-100 text-slate-900"
                  }`}
                >
                  {m.body}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="flex gap-2 border-t border-slate-100 p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (body.trim() && (await run(() => call(`/api/tickets/${id}/messages`, "POST", { body })))) setBody("");
        }}
      >
        <input value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder="Add a note…" className={`${inputClass} !mt-0`} />
        <button disabled={busy || !body.trim()} className={buttonClass.primary}>
          Add
        </button>
      </form>
      {error && (
        <div className="px-3 pb-3">
          <ErrorLine error={error} />
        </div>
      )}
    </Card>
  );
}

/** Files attached to a ticket; each can be opened in the document assistant. */
export function TicketFiles({ id, initial }: { id: number; initial: DocumentRow[] }) {
  const [docs, setDocs] = useState(initial);
  const { busy, error, run } = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const reading = docs.some((d) => d.status === "queued" || d.status === "indexing");
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(async () => {
      const { documents } = await call<{ documents: DocumentRow[] }>(`/api/documents?ticket=${id}`, "GET");
      setDocs(documents);
    }, 4000);
    return () => clearInterval(t);
  }, [reading, id]);

  const upload = (file: File) =>
    run(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("ticketId", String(id));
      await call("/api/documents", "POST", fd);
      const { documents } = await call<{ documents: DocumentRow[] }>(`/api/documents?ticket=${id}`, "GET");
      setDocs(documents);
    });

  return (
    <Card>
      <CardTitle
        aside={
          <div className="flex items-center">
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.xlsx,.docx,.csv,.txt,.md"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) upload(file);
              }}
            />
            <SamplePicker label="Use a sample" disabled={busy} onPick={upload} />
            <span className="mx-2 text-slate-300" aria-hidden>·</span>
            <button disabled={busy} onClick={() => fileRef.current?.click()} className="text-sm font-semibold text-indigo-700 hover:underline">
              {busy ? "Uploading…" : "+ Attach file"}
            </button>
          </div>
        }
      >
        Client records
      </CardTitle>
      {docs.length === 0 ? (
        <Empty>Attach the client&apos;s statements or records, then ask questions about them in the assistant.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-5 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-900 font-mono text-[10px] font-bold uppercase text-white">
                {d.kind.slice(0, 4)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{d.filename}</span>
                <span className="block text-xs text-slate-500">
                  {d.page_count} page{d.page_count === 1 ? "" : "s"} · {d.owner_name}
                </span>
              </span>
              <DocStatus doc={d} />
              <Link href={`/assistant?doc=${d.id}`} className="shrink-0 text-sm font-semibold text-indigo-700 hover:underline">
                Ask →
              </Link>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div className="px-5 pb-4">
          <ErrorLine error={error} />
        </div>
      )}
    </Card>
  );
}
