import Link from "next/link";
import type { User } from "@/lib/auth";
import { listItems, type ItemView } from "@/lib/compliance/service";
import { AREAS } from "@/lib/compliance/rules";
import { listEngagements, listTasks } from "@/lib/access";
import { canRaise, listTickets, ticketNo, type TicketView } from "@/lib/tickets";
import { ENGAGEMENT_STATUS, ITEM_STATUS, PRIORITY, TICKET_STATUS, daysUntil, fmtDate, inr } from "@/lib/format";
import { Badge, Card, Empty, Tabs, buttonClass, inputClass } from "./ui";

/*
 * The Work tab: recurring filings, engagements and tickets stay separate underneath (their own data, rules and
 * detail pages) and are listed here behind one set of filter pills. All lists are the same role-scoped
 * queries the old pages used.
 */

export type WorkType = "all" | "filings" | "engagements" | "tickets";
export const WORK_TYPES: { key: WorkType; label: string }[] = [
  { key: "all", label: "All" },
  { key: "filings", label: "Recurring filings" },
  { key: "engagements", label: "Engagements" },
  { key: "tickets", label: "Tickets" },
];
export type WorkParams = { type?: string; view?: string; area?: string; q?: string; status?: string };

const query = (params: Record<string, string | undefined>) => {
  const s = Object.entries(params)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join("&");
  return `/work${s ? `?${s}` : ""}`;
};

const Th = ({ cols }: { cols: string[] }) => (
  <thead className="bg-slate-50 text-xs">
    <tr>
      {cols.map((h) => (
        <th key={h} scope="col" className="px-5 py-3.5 font-mono font-medium uppercase tracking-wider text-slate-500">
          {h}
        </th>
      ))}
    </tr>
  </thead>
);

function DueCell({ due, done }: { due: string; done: boolean }) {
  const d = daysUntil(due);
  return (
    <td className="whitespace-nowrap px-5 py-3.5 font-mono text-sm">
      <span className={!done && d < 0 ? "font-bold text-rose-700" : ""}>{fmtDate(due)}</span>
      {!done && (
        <span className={`block text-[11px] ${d < 0 ? "text-rose-700" : d <= 3 ? "text-amber-700" : "text-slate-500"}`}>
          {d < 0 ? `${-d}d overdue` : d === 0 ? "due today" : `in ${d}d`}
        </span>
      )}
    </td>
  );
}

// ------------------------------------------------------------------ counts for the pills

export function workCounts(user: User) {
  const filings = listItems(user, { view: "due" }).length;
  const engagements = listEngagements(user).filter((e) => e.status !== "approved").length;
  const tickets = listTickets(user, { view: "open" }).length;
  return { all: filings + engagements + tickets, filings, engagements, tickets };
}

// ------------------------------------------------------------------ All: one list of open work

const TYPE_TONE = { filings: "indigo", engagements: "green", tickets: "amber" } as const;
const TYPE_LABEL = { filings: "Filing", engagements: "Engagement", tickets: "Ticket" } as const;

export function AllWork({ user, q }: { user: User; q?: string }) {
  type Row = { type: keyof typeof TYPE_LABEL; id: string; due: string; client: string; clientId?: number; title: string; sub: string; owner: string; status: { label: string; tone: string }; href: string };
  const rows: Row[] = [
    ...listItems(user, { view: "due", q }).map((it) => ({
      type: "filings" as const,
      id: `c${it.id}`,
      due: it.due_date,
      client: it.client_name,
      clientId: it.client_id,
      title: it.title,
      sub: `${it.area} · ${it.period}`,
      owner: it.assignee_name ?? "Unassigned",
      status: ITEM_STATUS[it.status],
      href: `/compliance/${it.id}`,
    })),
    ...listEngagements(user, { q })
      .filter((e) => e.status !== "approved")
      .map((e) => ({
        type: "engagements" as const,
        id: `e${e.id}`,
        due: e.deadline,
        client: e.client_name,
        title: e.title,
        sub: `Manager: ${e.manager_name}`,
        owner: e.manager_name,
        status: ENGAGEMENT_STATUS[e.status],
        href: `/engagements/${e.id}`,
      })),
    ...listTickets(user, { view: "open" })
      .filter((k) => !q || `${k.title} ${k.client_name}`.toLowerCase().includes(q.toLowerCase()))
      .map((k) => ({
        type: "tickets" as const,
        id: `t${k.id}`,
        due: k.due_date,
        client: k.client_name,
        title: k.title,
        sub: `${ticketNo(k.id)} · ${PRIORITY[k.priority].label} priority`,
        owner: k.assignee_name,
        status: TICKET_STATUS[k.status],
        href: `/tickets/${k.id}`,
      })),
  ].sort((a, b) => a.due.localeCompare(b.due));

  return (
    <>
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="type" value="all" />
        <label className="min-w-56 flex-1 text-sm font-medium">
          Search
          <input name="q" defaultValue={q ?? ""} placeholder="Client, filing, engagement or ticket" className={inputClass} />
        </label>
        <button className={buttonClass.dark}>Search</button>
        {q && (
          <Link href="/work" className={buttonClass.ghost}>
            Clear
          </Link>
        )}
      </form>
      <Card>
        {rows.length === 0 ? (
          <Empty>{q ? "Nothing open matches." : "No open work right now."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <Th cols={["Due", "Type", "Client", "Work", "Owner", "Status"]} />
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                    <DueCell due={r.due} done={false} />
                    <td className="px-5 py-3.5">
                      <Badge tone={TYPE_TONE[r.type]}>{TYPE_LABEL[r.type]}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-sm">
                      {r.clientId ? (
                        <Link href={`/clients/${r.clientId}`} className="font-semibold hover:text-indigo-700">
                          {r.client}
                        </Link>
                      ) : (
                        <span className="font-semibold">{r.client}</span>
                      )}
                    </td>
                    <th scope="row" className="px-5 py-3.5">
                      <Link href={r.href} className="font-bold hover:text-indigo-700">
                        {r.title}
                      </Link>
                      <span className="block text-xs font-normal text-slate-500">{r.sub}</span>
                    </th>
                    <td className="px-5 py-3.5 text-sm text-slate-700">{r.owner}</td>
                    <td className="px-5 py-3.5">
                      <Badge tone={r.status.tone as "slate"}>{r.status.label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ Recurring filings (the compliance calendar)

const FILING_VIEWS: { key: ItemView; label: string }[] = [
  { key: "due", label: "Open now" },
  { key: "overdue", label: "Overdue" },
  { key: "review", label: "Waiting for review" },
  { key: "mine", label: "Assigned to me" },
  { key: "filed", label: "Filed" },
  { key: "all", label: "Full calendar" },
];

export function FilingsWork({ user, sp }: { user: User; sp: WorkParams }) {
  const view = (FILING_VIEWS.some((v) => v.key === sp.view) ? sp.view : "due") as ItemView;
  const area = (AREAS as string[]).includes(sp.area ?? "") ? sp.area : undefined;
  const q = sp.q?.trim() || undefined;
  const items = listItems(user, { view, area, q });
  const counts = Object.fromEntries(
    FILING_VIEWS.filter((v) => v.key !== "all" && v.key !== "filed").map((v) => [v.key, listItems(user, { view: v.key }).length]),
  );

  return (
    <>
      <Tabs active={view} tabs={FILING_VIEWS.map((v) => ({ key: v.key, label: v.label, href: query({ type: "filings", view: v.key, area, q }), count: counts[v.key] }))} />
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="type" value="filings" />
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
        {(q || area) && (
          <Link href={query({ type: "filings", view })} className={buttonClass.ghost}>
            Clear
          </Link>
        )}
      </form>

      <Card>
        {items.length === 0 ? (
          <Empty>{view === "due" ? "Nothing is open right now." : "No items match."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <Th cols={["Due", "Client", "Filing", "Period", "Assigned to", "Status"]} />
              <tbody>
                {items.map((it) => {
                  const done = it.status === "filed" || it.status === "na";
                  const s = ITEM_STATUS[it.status];
                  return (
                    <tr key={it.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                      <DueCell due={it.due_date} done={done} />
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
    </>
  );
}

// ------------------------------------------------------------------ Engagements

export function EngagementsWork({ user, sp }: { user: User; sp: WorkParams }) {
  const q = sp.q?.trim() ?? "";
  const status = sp.status ?? "";
  const rows = listEngagements(user, { q: q || undefined, status: status || undefined });

  return (
    <>
      <form className="flex flex-wrap items-end gap-3" role="search">
        <input type="hidden" name="type" value="engagements" />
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
          <Link href="/work?type=engagements" className={buttonClass.ghost}>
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
              <Th cols={["Engagement", "Client", "Manager", "Progress", "Deadline", "Fee", "Status"]} />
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
                            <div className="h-full bg-emerald-500" style={{ width: `${tasks.length ? (done / tasks.length) * 100 : 0}%` }} />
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
    </>
  );
}

// ------------------------------------------------------------------ Tickets (special automation)

export function TicketsWork({ user, sp }: { user: User; sp: WorkParams }) {
  const views: { key: TicketView; label: string }[] = [
    { key: "open", label: "Open" },
    { key: "mine", label: "Assigned to me" },
    ...(canRaise(user) ? [{ key: "review" as const, label: "Waiting for my review" }] : []),
    { key: "resolved", label: "Resolved" },
    { key: "all", label: "All" },
  ];
  const view = (views.some((v) => v.key === sp.view) ? sp.view : "open") as TicketView;
  const tickets = listTickets(user, { view });

  return (
    <>
      <Tabs
        active={view}
        tabs={views.map((v) => ({
          key: v.key,
          label: v.label,
          href: query({ type: "tickets", view: v.key }),
          count: v.key === "all" || v.key === "resolved" ? undefined : listTickets(user, { view: v.key }).length,
        }))}
      />
      <Card>
        {tickets.length === 0 ? (
          <Empty>No tickets here.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <Th cols={["Ticket", "Client", "Assigned to", "Raised by", "Due", "Priority", "Status"]} />
              <tbody>
                {tickets.map((k) => {
                  const late = daysUntil(k.due_date) < 0 && k.status !== "resolved";
                  return (
                    <tr key={k.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                      <th scope="row" className="px-5 py-3.5">
                        <span className="block font-mono text-[11px] font-normal text-slate-500">{ticketNo(k.id)}</span>
                        <Link href={`/tickets/${k.id}`} className="font-bold hover:text-indigo-700">
                          {k.title}
                        </Link>
                      </th>
                      <td className="px-5 py-3.5 text-sm">{k.client_name}</td>
                      <td className="px-5 py-3.5 text-sm">{k.assignee_name}</td>
                      <td className="px-5 py-3.5 text-sm">{k.raised_by_name}</td>
                      <td className={`whitespace-nowrap px-5 py-3.5 font-mono text-sm ${late ? "font-bold text-rose-700" : ""}`}>{fmtDate(k.due_date)}</td>
                      <td className="px-5 py-3.5">
                        <Badge tone={PRIORITY[k.priority].tone}>{PRIORITY[k.priority].label}</Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge tone={TICKET_STATUS[k.status].tone}>{TICKET_STATUS[k.status].label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
