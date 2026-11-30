import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listEngagements, listTasks } from "@/lib/access";
import { ENGAGEMENT_STATUS, daysUntil, fmtDate, inr } from "@/lib/format";
import { Badge, Card, Empty, PageHeader, buttonClass, inputClass } from "@/components/ui";

export const metadata = { title: "Engagements" };

export default async function EngagementsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const user = await requireUser();
  const { q = "", status = "" } = await searchParams;
  const rows = listEngagements(user, { q: q.trim() || undefined, status: status || undefined });
  const canCreate = user.role === "partner" || user.role === "admin";

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="All engagements"
        title="Client engagements"
        sub={
          user.role === "staff"
            ? "Engagements where you have at least one task."
            : user.role === "admin"
              ? "Every engagement in the firm."
              : `Engagements where you are the ${user.role}.`
        }
        action={
          canCreate ? (
            <Link href="/engagements/new" className={buttonClass.primary}>
              + New engagement
            </Link>
          ) : undefined
        }
      />

      <form className="flex flex-wrap items-end gap-3" role="search">
        <label className="min-w-56 flex-1 text-sm font-medium">
          Search
          <input name="q" defaultValue={q} placeholder="Engagement or client name" className={inputClass} />
        </label>
        <label className="text-sm font-medium">
          Status
          <select name="status" defaultValue={status} className={inputClass}>
            <option value="">All</option>
            <option value="open">In progress</option>
            <option value="partner_review">With partner</option>
            <option value="approved">Ready to bill</option>
          </select>
        </label>
        <button className={buttonClass.dark}>Filter</button>
        {(q || status) && (
          <Link href="/engagements" className={buttonClass.ghost}>
            Clear
          </Link>
        )}
      </form>

      <Card>
        {rows.length === 0 ? (
          <Empty>No engagements match.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-slate-50 text-xs">
                <tr>
                  {["Engagement", "Client", "Manager", "Progress", "Deadline", "Fee", "Status"].map((h) => (
                    <th key={h} scope="col" className="px-5 py-3.5 font-mono font-medium uppercase tracking-wider text-slate-500">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const tasks = listTasks(e.id);
                  const done = tasks.filter((t) => t.status === "approved").length;
                  const d = daysUntil(e.deadline);
                  const s = ENGAGEMENT_STATUS[e.status];
                  return (
                    <tr key={e.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                      <th scope="row" className="px-5 py-4">
                        <Link href={`/engagements/${e.id}`} className="font-bold text-slate-900 hover:text-indigo-700">
                          {e.title}
                        </Link>
                      </th>
                      <td className="px-5 py-4 text-slate-700">{e.client_name}</td>
                      <td className="px-5 py-4 text-slate-700">{e.manager_name}</td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full bg-emerald-500"
                              style={{ width: `${tasks.length ? (done / tasks.length) * 100 : 0}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs text-slate-600">
                            {done}/{tasks.length}
                          </span>
                        </div>
                      </td>
                      <td className={`px-5 py-4 font-mono text-sm ${d < 0 && e.status !== "approved" ? "font-bold text-rose-700" : "text-slate-700"}`}>
                        {fmtDate(e.deadline)}
                      </td>
                      <td className="px-5 py-4 font-mono text-sm">{inr(e.fee)}</td>
                      <td className="px-5 py-4">
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
