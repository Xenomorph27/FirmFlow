import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listItems, type ItemView } from "@/lib/compliance/service";
import { ITEM_STATUS, daysUntil, fmtDate } from "@/lib/format";
import { AREAS } from "@/lib/compliance/rules";
import { Badge, Card, Empty, PageHeader, Tabs, buttonClass, inputClass } from "@/components/ui";

export const metadata = { title: "Compliance calendar" };

const VIEWS: { key: ItemView; label: string }[] = [
  { key: "due", label: "Open now" },
  { key: "overdue", label: "Overdue" },
  { key: "review", label: "Waiting for review" },
  { key: "mine", label: "Assigned to me" },
  { key: "filed", label: "Filed" },
  { key: "all", label: "Full calendar" },
];

export default async function CompliancePage({ searchParams }: { searchParams: Promise<{ view?: string; area?: string; q?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const view = (VIEWS.some((v) => v.key === sp.view) ? sp.view : "due") as ItemView;
  const area = (AREAS as string[]).includes(sp.area ?? "") ? sp.area : undefined;
  const q = sp.q?.trim() || undefined;
  const items = listItems(user, { view, area, q });
  const counts = Object.fromEntries(VIEWS.filter((v) => v.key !== "all" && v.key !== "filed").map((v) => [v.key, listItems(user, { view: v.key }).length]));
  const qs = (v: string) => `/compliance?view=${v}${area ? `&area=${encodeURIComponent(area)}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Standard automation"
        title="Compliance calendar"
        sub="Every recurring filing for every client, generated from editable due-date rules and the client's profile. Work opens a set number of days before each due date."
        action={
          user.role !== "staff" ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/rules" className={buttonClass.dark}>
                Rules and extensions
              </Link>
              <Link href="/clients" className={buttonClass.ghost}>
                Client profiles →
              </Link>
            </div>
          ) : undefined
        }
      />
      <Tabs active={view} tabs={VIEWS.map((v) => ({ key: v.key, label: v.label, href: qs(v.key), count: counts[v.key] }))} />
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="view" value={view} />
        <label className="min-w-56 flex-1 text-sm font-medium">
          Search
          <input name="q" defaultValue={q ?? ""} placeholder="Client, filing or period (e.g. Oct 2026)" className={inputClass} />
        </label>
        <label className="text-sm font-medium">
          Area
          <select name="area" defaultValue={area ?? ""} className={inputClass}>
            <option value="">All areas</option>
            {AREAS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <button className={buttonClass.dark}>Filter</button>
      </form>

      <Card>
        {items.length === 0 ? (
          <Empty>{view === "due" ? "Nothing is open right now." : "No items match."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead className="bg-slate-50 text-xs">
                <tr>
                  {["Due", "Client", "Filing", "Period", "Assigned to", "Status"].map((h) => (
                    <th key={h} scope="col" className="px-5 py-3.5 font-mono font-medium uppercase tracking-wider text-slate-500">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const d = daysUntil(it.due_date);
                  const done = it.status === "filed" || it.status === "na";
                  const s = ITEM_STATUS[it.status];
                  return (
                    <tr key={it.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-sm">
                        <span className={!done && d < 0 ? "font-bold text-rose-700" : ""}>{fmtDate(it.due_date)}</span>
                        {!done && (
                          <span className={`block text-[11px] ${d < 0 ? "text-rose-700" : d <= 3 ? "text-amber-700" : "text-slate-500"}`}>
                            {d < 0 ? `${-d}d overdue` : d === 0 ? "due today" : `in ${d}d`}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-sm">
                        <Link href={`/clients/${it.client_id}`} className="font-semibold hover:text-indigo-700">
                          {it.client_name}
                        </Link>
                      </td>
                      <th scope="row" className="px-5 py-3.5">
                        <Link href={`/compliance/${it.id}`} className="font-bold hover:text-indigo-700">
                          {it.title}
                        </Link>
                        <span className="block text-xs font-normal text-slate-500">{it.area}</span>
                      </th>
                      <td className="whitespace-nowrap px-5 py-3.5 text-sm text-slate-700">{it.period}</td>
                      <td className="px-5 py-3.5 text-sm text-slate-700">{it.assignee_name ?? "Unassigned"}</td>
                      <td className="px-5 py-3.5">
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
