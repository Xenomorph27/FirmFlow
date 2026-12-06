import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getEngagement, isManagerOf, isPartnerOf, listTasks } from "@/lib/access";
import { HttpError } from "@/lib/http";
import { db, plain, plainOne } from "@/lib/db";
import { people } from "@/lib/queries";
import { listDocuments } from "@/lib/documents";
import { ENGAGEMENT_STATUS, EVENT_LABEL, daysUntil, fmtDate, fmtTime, inr } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, Eyebrow } from "@/components/ui";
import { SpotCard } from "@/components/effects";
import { Conversation, DocumentsPanel, InvoicePanel, StagePanel, TaskList } from "@/components/engagement";

export default async function EngagementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  let e;
  try {
    e = getEngagement(user, id);
  } catch (err) {
    if (err instanceof HttpError) notFound();
    throw err;
  }

  const tasks = listTasks(e.id);
  const messages = plain<{ id: number; body: string; created_at: number; user_id: number; name: string; role: string }>(db()
    .prepare(
      `SELECT m.id, m.body, m.created_at, u.id AS user_id, u.name, u.role FROM messages m JOIN users u ON u.id = m.user_id
       WHERE m.engagement_id = ? ORDER BY m.created_at`,
    )
    .all(e.id));
  const events = db()
    .prepare(
      `SELECT ev.action, ev.detail, ev.created_at, u.name AS who FROM events ev JOIN users u ON u.id = ev.user_id
       WHERE ev.engagement_id = ? ORDER BY ev.created_at DESC`,
    )
    .all(e.id) as { action: string; detail: string; created_at: number; who: string }[];
  const invoice = plainOne<{ number: string; amount: number; gst_rate: number; created_at: number }>(
    db().prepare("SELECT number, amount, gst_rate, created_at FROM invoices WHERE engagement_id = ?").get(e.id),
  );
  const docs = listDocuments(user, e.id);
  const assignees = [...people("staff"), ...people("manager")].map((p) => ({ id: p.id, name: p.name }));

  const isManager = isManagerOf(user, e);
  const isPartner = isPartnerOf(user, e);
  const s = ENGAGEMENT_STATUS[e.status];
  const d = daysUntil(e.deadline);

  return (
    <div className="space-y-8">
      <div>
        <Link href="/work?type=engagements" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← All engagements
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow>{e.client_name}</Eyebrow>
            <h1 className="mt-2 text-balance text-3xl font-extrabold tracking-tight sm:text-4xl">{e.title}</h1>
          </div>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Partner", e.partner_name],
            ["Manager", e.manager_name],
            ["Deadline", `${fmtDate(e.deadline)}${e.status !== "approved" && d < 0 ? ` · ${-d}d overdue` : ""}`],
            ["Fee", inr(e.fee)],
          ].map(([k, v]) => (
            <SpotCard key={k} className="!rounded-xl px-4 py-3">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{k}</dt>
              <dd className={`mt-1 font-bold ${k === "Deadline" && d < 0 && e.status !== "approved" ? "text-rose-700" : ""}`}>{v}</dd>
            </SpotCard>
          ))}
        </dl>
        {e.instructions && (
          <p className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-950">
            <span className="font-bold">Instructions: </span>
            {e.instructions}
          </p>
        )}
      </div>

      <StagePanel
        engagementId={e.id}
        status={e.status}
        returnReason={e.return_reason}
        isManager={isManager}
        isPartner={isPartner}
        taskCount={tasks.length}
        approvedCount={tasks.filter((t) => t.status === "approved").length}
      />

      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        <div className="space-y-6">
          <TaskList
            engagementId={e.id}
            tasks={tasks}
            userId={user.id}
            isManager={isManager}
            open={e.status === "open"}
            assignees={assignees}
          />
          <DocumentsPanel engagementId={e.id} initial={docs} />
          {(e.status === "approved" || invoice) && (
            <InvoicePanel
              engagementId={e.id}
              canDraft={isManager || isPartner}
              clientName={e.client_name}
              clientGstin={e.client_gstin}
              title={e.title}
              invoice={invoice ?? null}
            />
          )}
        </div>
        <div className="space-y-6">
          <Conversation engagementId={e.id} userId={user.id} messages={messages} />
          <Card>
            <CardTitle>History</CardTitle>
            {events.length === 0 ? (
              <Empty>No activity yet.</Empty>
            ) : (
              <ol className="relative space-y-4 px-5 py-5">
                {events.map((ev, i) => (
                  <li key={i} className="relative border-l-2 border-slate-200 pl-4">
                    <span
                      className={`absolute -left-[5px] top-1.5 size-2 rounded-full ${
                        ev.action.includes("returned") ? "bg-rose-500" : ev.action.includes("approved") ? "bg-emerald-500" : "bg-indigo-500"
                      }`}
                    />
                    <p className="text-sm">
                      <span className="font-bold">{EVENT_LABEL[ev.action] ?? ev.action}</span>{" "}
                      <span className="text-slate-600">by {ev.who}</span>
                    </p>
                    {ev.detail && <p className="text-sm text-slate-600">{ev.detail}</p>}
                    <p className="font-mono text-[11px] text-slate-500">{fmtTime(ev.created_at)}</p>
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
