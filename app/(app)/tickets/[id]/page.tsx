import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { getTicket, ticketHistory, ticketMessages, ticketNo } from "@/lib/tickets";
import { listDocuments } from "@/lib/documents";
import { EVENT_LABEL, PRIORITY, TICKET_STATUS, daysUntil, fmtDate, fmtTime } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, Eyebrow } from "@/components/ui";
import { TicketActions, TicketConversation, TicketFiles } from "@/components/tickets";
import { TermsEditor } from "@/components/billing";
import { amountFor, gstOf, ticketBilling } from "@/lib/billing";
import { inr } from "@/lib/format";

const termText = (basis: string, amount: number, minutes: number, none: string) => {
  if (basis === "none") return none;
  if (basis === "fixed") return `${inr(amount)} fixed`;
  return `${inr(amount)} per hour${minutes ? ` · ${inr(amountFor(basis, amount, minutes))} for time logged so far` : ""}`;
};

const STAGES = [
  { key: "open", label: "Raised" },
  { key: "in_progress", label: "In progress" },
  { key: "reported", label: "Reported" },
  { key: "resolved", label: "Resolved" },
];

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  let k;
  try {
    k = getTicket(user, Number((await params).id));
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const messages = ticketMessages(k.id);
  const history = ticketHistory(k.id);
  const docs = listDocuments(user, undefined, k.id);
  const canReview = k.raised_by === user.id || user.role === "admin" || user.role === "partner";
  const stage = k.status === "reopened" ? 1 : STAGES.findIndex((s) => s.key === k.status);
  const d = daysUntil(k.due_date);
  const billing = ticketBilling(user, k.id);
  const seesClient = user.role !== "staff";
  const seesWorker = seesClient || k.assignee_id === user.id;
  const PAYOUT_TONE = { draft: "amber", approved: "indigo", paid: "green" } as const;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/work?type=tickets" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← All tickets
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow>
              {ticketNo(k.id)} ·{" "}
              <Link href={`/clients/${k.client_id}`} className="hover:underline">
                {k.client_name}
              </Link>
            </Eyebrow>
            <h1 className="mt-2 text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">{k.title}</h1>
          </div>
          <div className="flex gap-2">
            <Badge tone={PRIORITY[k.priority].tone}>{PRIORITY[k.priority].label}</Badge>
            <Badge tone={TICKET_STATUS[k.status].tone}>{TICKET_STATUS[k.status].label}</Badge>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Raised by", k.raised_by_name],
            ["Assigned to", k.assignee_name],
            ["Due", `${fmtDate(k.due_date)}${k.status !== "resolved" && d < 0 ? ` · ${-d}d overdue` : ""}`],
            ["Time logged", k.minutes_spent ? `${Math.floor(k.minutes_spent / 60)}h ${k.minutes_spent % 60}m` : "-"],
          ].map(([key, v]) => (
            <div key={key} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{key}</dt>
              <dd className={`mt-1 font-bold ${key === "Due" && k.status !== "resolved" && d < 0 ? "text-rose-700" : ""}`}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="overflow-hidden rounded-3xl bg-slate-900 text-slate-100 shadow-2xl shadow-slate-900/20">
        <div className="bg-grid-dark space-y-5 p-6 sm:p-7">
          <ol className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Ticket stages">
            {STAGES.map((s, i) => (
              <li
                key={s.key}
                className={`rounded-xl border px-4 py-3 ${i === stage ? "border-indigo-400 bg-indigo-500/15" : i < stage ? "border-emerald-500/40 bg-emerald-500/10" : "border-slate-700"}`}
              >
                <span className={`font-mono text-[11px] ${i < stage ? "text-emerald-400" : i === stage ? "text-indigo-300" : "text-slate-500"}`}>
                  {i < stage ? "✓ done" : i === stage ? "● current" : `0${i + 1}`}
                </span>
                <span className="mt-1 block font-bold text-white">{s.label}</span>
              </li>
            ))}
          </ol>
          {k.status === "reopened" && k.reopen_reason && (
            <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              <b className="text-rose-300">Reopened: </b>
              {k.reopen_reason}
            </p>
          )}
          <div className="rounded-2xl bg-white p-4 text-slate-900">
            <TicketActions id={k.id} status={k.status} isAssignee={k.assignee_id === user.id} canReview={canReview} />
            {k.assignee_id !== user.id && !canReview && <p className="text-sm text-slate-600">You can view this ticket.</p>}
            {k.assignee_id !== user.id && canReview && ["open", "in_progress", "reopened"].includes(k.status) && (
              <p className="mt-2 text-sm text-slate-600">Waiting for {k.assignee_name} to report a result.</p>
            )}
            {k.assignee_id === user.id && k.status === "reported" && <p className="text-sm text-slate-600">Reported. Waiting for {k.raised_by_name} to review.</p>}
            {k.status === "resolved" && !canReview && <p className="text-sm text-emerald-700">Resolved.</p>}
          </div>
        </div>
      </div>

      {seesWorker && (
        <Card className="overflow-hidden">
          <CardTitle
            aside={
              canReview && k.status !== "resolved" ? (
                <TermsEditor
                  id={k.id}
                  initial={{ client_billing: k.client_billing, client_amount: k.client_amount, worker_basis: k.worker_basis, worker_amount: k.worker_amount }}
                />
              ) : undefined
            }
          >
            Billing
          </CardTitle>
          <div className="grid gap-4 p-5 md:grid-cols-2">
            {seesClient && (
              <div className="rounded-xl border border-slate-200 px-4 py-3">
                <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Client invoice</p>
                {billing.invoice ? (
                  <Link href={`/billing/invoices/${billing.invoice.id}`} className="mt-1 block font-bold text-indigo-700 hover:underline">
                    {billing.invoice.number} · {inr(billing.invoice.amount + gstOf(billing.invoice))} incl. GST
                  </Link>
                ) : (
                  <p className="mt-1 font-bold">{termText(k.client_billing, k.client_amount, k.minutes_spent, "Not billed")}</p>
                )}
                {!billing.invoice && k.client_billing !== "none" && <p className="mt-0.5 text-xs text-slate-500">Drafted when the ticket is resolved.</p>}
              </div>
            )}
            <div className="rounded-xl border border-slate-200 px-4 py-3">
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Payout to {k.assignee_name}</p>
              {billing.payout ? (
                <Link href={`/billing/payouts/${billing.payout.id}`} className="mt-1 flex flex-wrap items-center gap-2 font-bold text-indigo-700 hover:underline">
                  {billing.payout.number} · {inr(billing.payout.amount)}
                  <Badge tone={PAYOUT_TONE[billing.payout.status]}>{billing.payout.status === "draft" ? "To approve" : billing.payout.status === "approved" ? "Approved, to pay" : "Paid"}</Badge>
                </Link>
              ) : (
                <p className="mt-1 font-bold">{termText(k.worker_basis, k.worker_amount, k.minutes_spent, "Not paid separately")}</p>
              )}
              {!billing.payout && k.worker_basis !== "none" && <p className="mt-0.5 text-xs text-slate-500">Drafted when the ticket is resolved.</p>}
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardTitle>Brief</CardTitle>
            <p className="whitespace-pre-wrap px-5 py-4 leading-relaxed text-slate-700">{k.description || "No details given."}</p>
          </Card>
          <Card className={k.result ? "border-emerald-300" : ""}>
            <CardTitle aside={k.status === "resolved" ? <Badge tone="green">Accepted</Badge> : k.result ? <Badge tone="amber">Awaiting review</Badge> : undefined}>
              Result
            </CardTitle>
            {k.result ? (
              <p className="whitespace-pre-wrap px-5 py-4 leading-relaxed">{k.result}</p>
            ) : (
              <Empty>No result reported yet.</Empty>
            )}
          </Card>
          <TicketFiles id={k.id} initial={docs} />
        </div>
        <div className="space-y-6">
          <TicketConversation id={k.id} userId={user.id} messages={messages} />
          <Card>
            <CardTitle>History</CardTitle>
            {history.length === 0 ? (
              <Empty>No activity yet.</Empty>
            ) : (
              <ol className="space-y-3 px-5 py-4">
                {history.map((h, i) => (
                  <li key={i} className="border-l-2 border-slate-200 pl-4 text-sm">
                    <b>{EVENT_LABEL[h.action] ?? h.action}</b> <span className="text-slate-600">by {h.who}</span>
                    {h.detail && <span className="block text-slate-600">{h.detail}</span>}
                    <span className="font-mono text-[11px] text-slate-500">{fmtTime(h.created_at)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
