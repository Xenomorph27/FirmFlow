"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { call } from "@/lib/client";
import { TASK_STATUS, daysUntil, fmtDate, fmtTime, inr, today, ROLE_LABEL } from "@/lib/format";
import type { DocumentRow } from "@/lib/documents";
import type { Task } from "@/lib/access";
import { Avatar, Badge, Card, CardTitle, Empty, buttonClass, inputClass } from "./ui";
import { SamplePicker } from "./SamplePicker";

/** Runs an API call, refreshes the server-rendered page, and tracks busy/error state. */
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

function ErrorLine({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
      {error}
    </p>
  );
}

// ------------------------------------------------------------------ stages

const STAGES = [
  { key: "work", label: "Staff work" },
  { key: "manager", label: "Manager review" },
  { key: "partner", label: "Partner approval" },
  { key: "bill", label: "Ready to bill" },
];

export function StagePanel({
  engagementId,
  status,
  returnReason,
  isManager,
  isPartner,
  taskCount,
  approvedCount,
}: {
  engagementId: number;
  status: string;
  returnReason: string;
  isManager: boolean;
  isPartner: boolean;
  taskCount: number;
  approvedCount: number;
}) {
  const { busy, error, run } = useAction();
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState("");
  const allApproved = taskCount > 0 && approvedCount === taskCount;
  const current = status === "approved" ? 3 : status === "partner_review" ? 2 : allApproved ? 1 : 0;
  const act = (action: string, body: object = {}) =>
    run(() => call(`/api/engagements/${engagementId}/workflow`, "POST", { action, ...body }));

  return (
    <div className="overflow-hidden rounded-3xl bg-slate-900 text-slate-100 shadow-2xl shadow-slate-900/20">
      <div className="bg-grid-dark p-6 sm:p-7">
        <ol className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Approval stages">
          {STAGES.map((st, i) => {
            const done = i < current;
            const active = i === current;
            return (
              <li
                key={st.key}
                aria-current={active ? "step" : undefined}
                className={`rounded-xl border px-4 py-3 transition-colors ${
                  active
                    ? "border-indigo-400 bg-indigo-500/15"
                    : done
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : "border-slate-700"
                }`}
              >
                <span className={`font-mono text-[11px] ${done ? "text-emerald-400" : active ? "text-indigo-300" : "text-slate-500"}`}>
                  {done ? "✓ done" : active ? "● current" : `0${i + 1}`}
                </span>
                <span className="mt-1 block font-bold text-white">{st.label}</span>
              </li>
            );
          })}
        </ol>

        {returnReason && status === "open" && (
          <p className="mt-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
            <span className="font-bold text-rose-300">Returned by partner: </span>
            {returnReason}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {status === "open" && (
            <p className="text-sm text-slate-300">
              {approvedCount} of {taskCount} task{taskCount === 1 ? "" : "s"} approved by the manager.
            </p>
          )}
          {status === "open" && isManager && (
            <button
              disabled={busy || !allApproved}
              onClick={() => act("send_to_partner")}
              title={allApproved ? "" : "Approve every task first"}
              className={`${buttonClass.primary} ml-auto`}
            >
              Send to partner for approval →
            </button>
          )}
          {status === "partner_review" && (
            <p className="text-sm text-slate-300">The manager has approved all work. Waiting for the partner&apos;s decision.</p>
          )}
          {status === "partner_review" && isPartner && !returning && (
            <div className="ml-auto flex gap-2">
              <button disabled={busy} onClick={() => setReturning(true)} className={buttonClass.red}>
                Return to manager
              </button>
              <button disabled={busy} onClick={() => act("partner_approve")} className={buttonClass.green}>
                ✓ Give final approval
              </button>
            </div>
          )}
          {status === "approved" && (
            <p className="text-sm font-semibold text-emerald-300">
              ✓ Final approval given. This engagement is ready for billing.
            </p>
          )}
        </div>

        {returning && (
          <form
            className="mt-4 flex flex-wrap gap-2"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (await act("partner_return", { reason })) setReturning(false);
            }}
          >
            <input
              autoFocus
              required
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
              placeholder="What needs to change?"
              className="min-w-64 flex-1 rounded-lg border border-slate-600 bg-slate-950/60 px-3.5 py-2.5 text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
            <button type="button" onClick={() => setReturning(false)} className={buttonClass.ghost}>
              Cancel
            </button>
            <button disabled={busy} className={buttonClass.red}>
              Return with reason
            </button>
          </form>
        )}
        {error && <p role="alert" className="mt-4 text-sm font-semibold text-rose-300">{error}</p>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- tasks

export function TaskList({
  engagementId,
  tasks,
  userId,
  isManager,
  open,
  assignees,
}: {
  engagementId: number;
  tasks: Task[];
  userId: number;
  isManager: boolean;
  open: boolean;
  assignees: { id: number; name: string }[];
}) {
  const { busy, error, run } = useAction();
  const [returningId, setReturningId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [adding, setAdding] = useState(false);
  const act = (taskId: number, action: string, extra: object = {}) =>
    run(() => call(`/api/tasks/${taskId}`, "PATCH", { action, ...extra }));

  async function addTask(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const form = ev.currentTarget;
    const ok = await run(() =>
      call(`/api/engagements/${engagementId}/tasks`, "POST", {
        title: f.get("title"),
        assigneeId: f.get("assigneeId"),
        dueDate: f.get("dueDate"),
        instructions: f.get("instructions"),
      }),
    );
    if (ok) {
      form.reset();
      setAdding(false);
    }
  }

  return (
    <Card>
      <CardTitle
        aside={
          isManager && open && !adding ? (
            <button onClick={() => setAdding(true)} className="text-sm font-semibold text-indigo-700 hover:underline">
              + Add task
            </button>
          ) : undefined
        }
      >
        Tasks
      </CardTitle>

      {adding && (
        <form onSubmit={addTask} className="space-y-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4">
          <input name="title" required maxLength={200} placeholder="Task, e.g. Reconcile Q2 purchase register" className={inputClass} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Assign to
              <select name="assigneeId" required className={inputClass}>
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Due
              <input name="dueDate" type="date" required min={today()} className={inputClass} />
            </label>
          </div>
          <input name="instructions" maxLength={1000} placeholder="Instructions (optional)" className={inputClass} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdding(false)} className={buttonClass.ghost}>
              Cancel
            </button>
            <button disabled={busy} className={buttonClass.primary}>
              Assign task
            </button>
          </div>
        </form>
      )}

      {tasks.length === 0 ? (
        <Empty>{isManager ? "No tasks yet. Add the first one." : "No tasks yet."}</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {tasks.map((t) => {
            const st = TASK_STATUS[t.status];
            const mine = t.assignee_id === userId;
            const d = daysUntil(t.due_date);
            const late = d < 0 && t.status !== "approved";
            return (
              <li key={t.id} className={`px-5 py-4 ${mine && open && t.status !== "approved" ? "bg-indigo-50/40" : ""}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <Avatar name={t.assignee_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{t.title}</p>
                    <p className="text-sm text-slate-600">
                      {t.assignee_name}
                      {mine && " (you)"} ·{" "}
                      <span className={late ? "font-bold text-rose-700" : ""}>
                        due {fmtDate(t.due_date)}
                        {late && ` · ${-d}d overdue`}
                      </span>
                    </p>
                    {t.instructions && <p className="mt-1 text-sm text-slate-600">{t.instructions}</p>}
                    {t.status === "returned" && t.return_reason && (
                      <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
                        <span className="font-bold">Returned: </span>
                        {t.return_reason}
                      </p>
                    )}
                  </div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>

                {open && (
                  <div className="mt-3 flex flex-wrap justify-end gap-2 pl-10">
                    {mine && (t.status === "todo" || t.status === "returned") && (
                      <button disabled={busy} onClick={() => act(t.id, "start")} className={buttonClass.ghost}>
                        Start
                      </button>
                    )}
                    {mine && ["todo", "in_progress", "returned"].includes(t.status) && (
                      <button disabled={busy} onClick={() => act(t.id, "submit")} className={buttonClass.dark}>
                        Submit for review
                      </button>
                    )}
                    {isManager && t.status === "submitted" && returningId !== t.id && (
                      <>
                        <button disabled={busy} onClick={() => setReturningId(t.id)} className={buttonClass.red}>
                          Return
                        </button>
                        <button disabled={busy} onClick={() => act(t.id, "approve")} className={buttonClass.green}>
                          ✓ Approve
                        </button>
                      </>
                    )}
                  </div>
                )}
                {returningId === t.id && (
                  <form
                    className="mt-3 flex flex-wrap gap-2 pl-10"
                    onSubmit={async (ev) => {
                      ev.preventDefault();
                      if (await act(t.id, "return", { reason })) {
                        setReturningId(null);
                        setReason("");
                      }
                    }}
                  >
                    <input
                      autoFocus
                      required
                      value={reason}
                      onChange={(ev) => setReason(ev.target.value)}
                      placeholder="What needs to change?"
                      className={`${inputClass} !mt-0 min-w-56 flex-1`}
                    />
                    <button type="button" onClick={() => setReturningId(null)} className={buttonClass.ghost}>
                      Cancel
                    </button>
                    <button disabled={busy} className={buttonClass.red}>
                      Return with reason
                    </button>
                  </form>
                )}
              </li>
            );
          })}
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

// ------------------------------------------------------------ conversation

export function Conversation({
  engagementId,
  userId,
  messages,
}: {
  engagementId: number;
  userId: number;
  messages: { id: number; body: string; created_at: number; user_id: number; name: string; role: string }[];
}) {
  const { busy, error, run } = useAction();
  const [body, setBody] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  // Pick up teammates' messages without a manual refresh.
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [router]);

  return (
    <Card className="flex flex-col">
      <CardTitle aside={<span className="font-mono text-xs text-slate-500">{messages.length} messages</span>}>
        Job conversation
      </CardTitle>
      <div ref={listRef} className="max-h-[26rem] min-h-40 space-y-3 overflow-y-auto px-5 py-4">
        {messages.length === 0 && <p className="py-6 text-center text-sm text-slate-500">No messages yet. Start the thread.</p>}
        {messages.map((m) => {
          const mine = m.user_id === userId;
          return (
            <div key={m.id} className={`flex gap-2.5 ${mine ? "flex-row-reverse" : ""}`}>
              <Avatar name={m.name} size="sm" />
              <div className={`max-w-[80%] ${mine ? "text-right" : ""}`}>
                <p className="text-[11px] text-slate-500">
                  <span className="font-bold text-slate-700">{mine ? "You" : m.name}</span> · {ROLE_LABEL[m.role]} ·{" "}
                  {fmtTime(m.created_at)}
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
        onSubmit={async (ev) => {
          ev.preventDefault();
          if (!body.trim()) return;
          if (await run(() => call(`/api/engagements/${engagementId}/messages`, "POST", { body }))) setBody("");
        }}
      >
        <label className="sr-only" htmlFor="msg">
          Message
        </label>
        <input
          id="msg"
          value={body}
          onChange={(ev) => setBody(ev.target.value)}
          placeholder="Write to the team on this job…"
          maxLength={4000}
          className={`${inputClass} !mt-0`}
        />
        <button disabled={busy || !body.trim()} className={buttonClass.primary}>
          Send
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

// --------------------------------------------------------------- documents

export function DocumentsPanel({ engagementId, initial }: { engagementId: number; initial: DocumentRow[] }) {
  const [docs, setDocs] = useState(initial);
  const { busy, error, run } = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const indexing = docs.some((d) => d.status === "queued" || d.status === "indexing");

  useEffect(() => {
    if (!indexing) return;
    const t = setInterval(async () => {
      const { documents } = await call<{ documents: DocumentRow[] }>(`/api/documents?engagement=${engagementId}`, "GET");
      setDocs(documents);
    }, 4000);
    return () => clearInterval(t);
  }, [indexing, engagementId]);

  const upload = (file: File) =>
    run(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("engagementId", String(engagementId));
      await call("/api/documents", "POST", fd);
      const { documents } = await call<{ documents: DocumentRow[] }>(`/api/documents?engagement=${engagementId}`, "GET");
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
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                ev.target.value = "";
                if (file) upload(file);
              }}
            />
            <SamplePicker label="Use a sample" disabled={busy} onPick={upload} />
            <span className="mx-2 text-slate-300" aria-hidden>·</span>
            <button disabled={busy} onClick={() => fileRef.current?.click()} className="text-sm font-semibold text-indigo-700 hover:underline">
              {busy ? "Uploading…" : "+ Upload document"}
            </button>
          </div>
        }
      >
        Documents
      </CardTitle>
      {docs.length === 0 ? (
        <Empty>No documents yet. Upload a PDF, Excel, Word or CSV file to ask questions about it.</Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {docs.map((d) => (
            <DocRow key={d.id} doc={d} />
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

export function DocStatus({ doc }: { doc: DocumentRow }) {
  if (doc.status === "ready") return <Badge tone={doc.pages_failed ? "amber" : "green"}>{doc.pages_failed ? `Ready · ${doc.pages_failed} page(s) unread` : "Ready"}</Badge>;
  if (doc.status === "failed") return <Badge tone="red">Failed</Badge>;
  if (doc.error) return <Badge tone="red">Paused</Badge>;
  return (
    <Badge tone="indigo">
      Reading {doc.pages_done + doc.pages_failed}/{doc.page_count}
    </Badge>
  );
}

function DocRow({ doc }: { doc: DocumentRow }) {
  return (
    <li className="flex items-center gap-3 px-5 py-3.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-900 font-mono text-[10px] font-bold uppercase text-white">
        {doc.kind.slice(0, 4)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{doc.filename}</span>
        <span className="block text-xs text-slate-500">
          {doc.page_count} page{doc.page_count === 1 ? "" : "s"} · {doc.owner_name} · {fmtTime(doc.created_at)}
          {doc.error && doc.status !== "ready" && <span className="text-rose-700"> · {doc.error}</span>}
        </span>
      </span>
      <DocStatus doc={doc} />
      <Link href={`/assistant?doc=${doc.id}`} className="shrink-0 text-sm font-semibold text-indigo-700 hover:underline">
        Ask →
      </Link>
    </li>
  );
}

// ----------------------------------------------------------------- invoice

export function InvoicePanel({
  engagementId,
  canDraft,
  clientName,
  clientGstin,
  title,
  invoice,
}: {
  engagementId: number;
  canDraft: boolean;
  clientName: string;
  clientGstin: string;
  title: string;
  invoice: { number: string; amount: number; gst_rate: number; created_at: number } | null;
}) {
  const { busy, error, run } = useAction();
  if (!invoice) {
    return (
      <Card className="border-emerald-300">
        <CardTitle>Billing</CardTitle>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-sm text-slate-700">Approved and ready to bill. Prepare a draft invoice to review. Nothing is sent.</p>
          {canDraft && (
            <button disabled={busy} onClick={() => run(() => call(`/api/engagements/${engagementId}/invoice`))} className={buttonClass.green}>
              Prepare draft invoice
            </button>
          )}
        </div>
        {error && (
          <div className="px-5 pb-4">
            <ErrorLine error={error} />
          </div>
        )}
      </Card>
    );
  }
  const gst = Math.round((invoice.amount * invoice.gst_rate) / 100);
  return (
    <Card className="border-emerald-300">
      <CardTitle aside={<Badge tone="amber">Draft · not sent</Badge>}>Invoice {invoice.number}</CardTitle>
      <div className="px-5 py-4 text-sm">
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Bill to</p>
            <p className="font-bold">{clientName}</p>
            {clientGstin && <p className="font-mono text-xs text-slate-600">GSTIN {clientGstin}</p>}
          </div>
          <div className="text-right">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Prepared</p>
            <p>{fmtTime(invoice.created_at)}</p>
          </div>
        </div>
        <table className="mt-4 w-full">
          <tbody className="font-mono">
            <tr className="border-t border-slate-100">
              <td className="py-2 font-sans">{title}</td>
              <td className="py-2 text-right">{inr(invoice.amount)}</td>
            </tr>
            <tr className="border-t border-slate-100 text-slate-600">
              <td className="py-2 font-sans">GST @ {invoice.gst_rate}%</td>
              <td className="py-2 text-right">{inr(gst)}</td>
            </tr>
            <tr className="border-t-2 border-slate-900 text-base font-bold">
              <td className="py-2 font-sans">Total</td>
              <td className="py-2 text-right text-emerald-700">{inr(invoice.amount + gst)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-xs text-slate-500">
          FirmFlow only prepares drafts. Review the figures and issue the invoice from your billing software.
        </p>
      </div>
    </Card>
  );
}
