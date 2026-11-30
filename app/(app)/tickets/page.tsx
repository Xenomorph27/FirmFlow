import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canRaise, listTickets, ticketNo, type TicketView } from "@/lib/tickets";
import { PRIORITY, TICKET_STATUS, daysUntil, fmtDate } from "@/lib/format";
import { Badge, Card, Empty, PageHeader, Tabs, buttonClass } from "@/components/ui";

export const metadata = { title: "Tickets" };

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Special automation"
        title="Tickets"
        sub="One-off work for a client: a manager raises a ticket, the assignee works it and reports the result, and the manager resolves or reopens it."
        action={
          canRaise(user) ? (
            <Link href="/tickets/new" className={buttonClass.primary}>
              + Raise ticket
            </Link>
          ) : undefined
        }
      />
      <Tabs
        active={view}
        tabs={views.map((v) => ({ key: v.key, label: v.label, href: `/tickets?view=${v.key}`, count: v.key === "all" || v.key === "resolved" ? undefined : listTickets(user, { view: v.key }).length }))}
      />
      <Card>
        {tickets.length === 0 ? (
          <Empty>No tickets here.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead className="bg-slate-50 text-xs">
                <tr>
                  {["Ticket", "Client", "Assigned to", "Raised by", "Due", "Priority", "Status"].map((h) => (
                    <th key={h} scope="col" className="px-5 py-3.5 font-mono font-medium uppercase tracking-wider text-slate-500">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tickets.map((k) => {
                  const d = daysUntil(k.due_date);
                  const late = d < 0 && k.status !== "resolved";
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
    </div>
  );
}
