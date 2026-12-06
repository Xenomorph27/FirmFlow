import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { getItem, itemHistory, itemStages, loadBlueprints } from "@/lib/compliance/service";
import { people } from "@/lib/queries";
import { EVENT_LABEL, ITEM_STATUS, daysUntil, fmtDate, fmtTime } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, Eyebrow, buttonClass } from "@/components/ui";
import { ItemActions, StageList } from "@/components/compliance";
import { NewForm } from "@/components/forms";
import { listForms } from "@/lib/forms";
import { FORM_STATUS } from "@/lib/templates";

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  let it;
  try {
    it = getItem(user, Number((await params).id));
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const history = itemHistory(it.id);
  const stages = itemStages(it.id);
  const review = listForms(user, { template: "filing_review", complianceId: it.id })[0];
  const blueprint = loadBlueprints().find((b) => b.enabled && b.codes.split(",").includes(it.code));
  const canManage = user.role === "admin" || it.manager_id === user.id || it.partner_id === user.id;
  const s = ITEM_STATUS[it.status];
  const d = daysUntil(it.due_date);
  const done = it.status === "filed" || it.status === "na";
  const assignable = [...people("staff"), ...people("manager")].map((p) => ({ id: p.id, name: p.name }));

  return (
    <div className="space-y-8">
      <div>
        <Link href="/work?type=filings" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← Recurring filings
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <Eyebrow>
              <Link href={`/clients/${it.client_id}`} className="hover:underline">
                {it.client_name}
              </Link>{" "}
              · {it.area}
            </Eyebrow>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">{it.title}</h1>
            <p className="mt-1 text-lg text-slate-600">{it.period}</p>
          </div>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Due date", `${fmtDate(it.due_date)}${!done ? (d < 0 ? ` · ${-d}d overdue` : d === 0 ? " · today" : ` · in ${d}d`) : ""}`],
            ["Assigned to", it.assignee_name ?? "Unassigned"],
            ["Acknowledgement", it.ack_number || "Not filed yet"],
            ["Filed on", it.filed_on ? fmtDate(it.filed_on) : "-"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{k}</dt>
              <dd className={`mt-1 font-bold ${k === "Due date" && !done && d < 0 ? "text-rose-700" : ""} ${k === "Acknowledgement" ? "font-mono" : ""}`}>{v}</dd>
            </div>
          ))}
        </dl>
        {it.status === "returned" && it.return_reason && (
          <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <b>Returned: </b>
            {it.return_reason}
          </p>
        )}
        {it.note && (
          <p className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-950">
            <b>Note: </b>
            {it.note}
          </p>
        )}
      </div>

      <Card className="p-5">
        <h2 className="mb-3 font-bold">What happens next</h2>
        <ol className="mb-4 grid gap-2 text-sm sm:grid-cols-4">
          {["Prepare", "Manager review", "File on portal", "Record acknowledgement"].map((step, i) => {
            const reached = ["in_progress", "submitted", "approved", "filed"].indexOf(it.status);
            return (
              <li key={step} className={`rounded-lg border px-3 py-2 ${i <= reached ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-slate-200 text-slate-600"}`}>
                <span className="font-mono text-[11px]">0{i + 1}</span> {step}
              </li>
            );
          })}
        </ol>
        <ItemActions
          id={it.id}
          status={it.status}
          isAssignee={it.assignee_id === user.id}
          canManage={canManage}
          dueDate={it.due_date}
          people={assignable}
        />
        {!canManage && it.assignee_id !== user.id && <p className="text-sm text-slate-500">You can view this item but not act on it.</p>}
      </Card>

      {stages.length > 0 && (
        <Card spotlight className="overflow-hidden">
          <CardTitle aside={<span className="font-mono text-xs text-slate-500">{stages.filter((s) => s.done_at).length} of {stages.length} done</span>}>
            Workflow · {blueprint?.title ?? "blueprint"}
          </CardTitle>
          <div className="p-5">
            <StageList stages={stages} userId={user.id} canManage={canManage} closed={done} />
          </div>
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <h2 className="font-bold">Filing and audit review checklist</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {review
              ? `${FORM_STATUS[review.status].label}${review.approved_by_name ? ` · ${review.approved_by_name}` : ""}`
              : "Reconciliation checks, working-paper sign-off, UDIN and filing reference, partner approval."}
          </p>
        </div>
        {review ? (
          <Link href={`/forms/${review.id}`} className={buttonClass.dark}>
            Open checklist
          </Link>
        ) : (
          !done && <NewForm compact complianceId={it.id} label="Start review checklist" templates={[{ key: "filing_review", title: "Filing review", hasPeriod: false }]} />
        )}
      </Card>

      <Card>
        <CardTitle>History</CardTitle>
        {history.length === 0 ? (
          <Empty>Generated automatically from the client&apos;s compliance profile. No actions yet.</Empty>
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
  );
}
