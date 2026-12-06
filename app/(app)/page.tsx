import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { overdueTasks, readyToBill, recentActivity, waitingOn } from "@/lib/queries";
import { EVENT_LABEL, daysUntil, fmtDate, fmtTime, inr } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, PageHeader, buttonClass } from "@/components/ui";
import { StatsBand } from "@/components/StatsBand";
import { listItems, myStages } from "@/lib/compliance/service";
import { listTickets } from "@/lib/tickets";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const user = await requireUser();
  const waiting = waitingOn(user);
  const overdue = overdueTasks(user);
  const bill = readyToBill(user);
  const activity = recentActivity(user);
  const canCreate = user.role === "partner" || user.role === "admin";
  const complianceOverdue = listItems(user, { view: "overdue" }).length;
  const openTickets = listTickets(user, { view: "open" }).length;
  const stages = myStages(user, 6);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`Good to see you, ${user.name.split(" ")[0]}`}
        title="What needs attention"
        sub="Filing stages and items waiting on you, overdue work, and jobs ready for billing."
        action={
          canCreate ? (
            <Link href="/engagements/new" className={buttonClass.primary}>
              + New engagement
            </Link>
          ) : undefined
        }
      />

      <StatsBand
        stats={[
          { value: waiting.length, label: "items waiting on you", tone: waiting.length ? "amber" : undefined },
          { value: complianceOverdue + overdue.length, label: "overdue filings and tasks", tone: complianceOverdue + overdue.length ? "red" : "green" },
          { value: openTickets, label: "open tickets (special work)" },
          { value: bill.length, label: "approved, ready to bill", tone: "green" },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardTitle aside={<Badge tone={waiting.length ? "amber" : "green"}>{waiting.length} open</Badge>}>
            Waiting on you
          </CardTitle>
          {waiting.length === 0 ? (
            <Empty>Nothing is waiting on you right now.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {waiting.map((w, i) => {
                const d = daysUntil(w.due);
                return (
                  <li key={i}>
                    <Link
                      href={w.href ?? `/engagements/${w.engagementId}`}
                      className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-slate-50"
                    >
                      <span
                        className={`size-2.5 shrink-0 rounded-full ${w.reason.startsWith("Returned") ? "bg-rose-500" : "bg-amber-500"}`}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{w.title}</span>
                        <span className="block truncate text-sm text-slate-600">
                          {w.reason} · {w.kind !== "engagement" ? `${w.engagementTitle}, ` : ""}
                          {w.clientName}
                        </span>
                      </span>
                      <span className={`shrink-0 font-mono text-xs ${d < 0 ? "font-bold text-rose-700" : "text-slate-500"}`}>
                        {d < 0 ? `${-d}d overdue` : d === 0 ? "due today" : `due ${fmtDate(w.due)}`}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card spotlight>
            <CardTitle aside={<span className="font-mono text-xs text-slate-500">from workflow blueprints</span>}>Your next steps</CardTitle>
            {stages.length === 0 ? (
              <Empty>No filing stages waiting on you.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {stages.map((s) => {
                  const d = daysUntil(s.due_date);
                  return (
                    <li key={s.id}>
                      <Link href={`/compliance/${s.compliance_id}`} className="block px-5 py-3.5 hover:bg-slate-50">
                        <span className="block font-semibold">{s.title}</span>
                        <span className="block text-sm text-slate-600">
                          {s.item_title} · {s.period} · {s.client_name}
                        </span>
                        <span className={`block text-xs font-semibold ${d < 0 ? "text-rose-700" : d <= 2 ? "text-amber-700" : "text-slate-500"}`}>
                          {d < 0 ? `${-d}d late` : d === 0 ? "Today" : `By ${fmtDate(s.due_date)}`}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card spotlight>
            <CardTitle>Overdue</CardTitle>
            {overdue.length === 0 ? (
              <Empty>No overdue tasks.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {overdue.map((t) => (
                  <li key={t.id}>
                    <Link href={`/engagements/${t.eid}`} className="block px-5 py-3.5 hover:bg-slate-50">
                      <span className="block font-semibold">{t.title}</span>
                      <span className="block text-sm text-rose-700">
                        {-daysUntil(t.due_date)}d overdue · {t.assignee}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card spotlight>
            <CardTitle>Ready to bill</CardTitle>
            {bill.length === 0 ? (
              <Empty>No approved engagements yet.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {bill.map((e) => (
                  <li key={e.id}>
                    <Link href={`/engagements/${e.id}`} className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{e.title}</span>
                        <span className="block text-sm text-slate-600">{e.client_name}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-mono font-bold text-emerald-700">{inr(e.fee)}</span>
                        <span className="block text-xs text-slate-500">{e.invoice_number ? "draft prepared" : "no draft yet"}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card>
        <CardTitle aside={<Link href="/work?type=engagements" className="text-sm font-semibold text-indigo-700 hover:underline">All engagements →</Link>}>
          Recent activity
        </CardTitle>
        {activity.length === 0 ? (
          <Empty>No activity yet.</Empty>
        ) : (
          <ol className="divide-y divide-slate-100">
            {activity.map((a, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-3 text-sm">
                <span className="font-mono text-xs text-slate-500">{fmtTime(a.created_at)}</span>
                <span className="font-bold">{a.who}</span>
                <span className="text-slate-700">{EVENT_LABEL[a.action] ?? a.action}</span>
                <Link href={`/engagements/${a.eid}`} className="text-indigo-700 hover:underline">
                  {a.etitle}
                </Link>
                {a.detail && <span className="w-full truncate text-slate-500 sm:w-auto">{a.detail}</span>}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
