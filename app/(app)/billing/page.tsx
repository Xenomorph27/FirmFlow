import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { BASIS_LABEL, billingTotals, canSeeInvoices, gstOf, isFinance, listInvoices, listPayouts } from "@/lib/billing";
import { fmtDate, fmtTime, inr } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, PageHeader, Tabs } from "@/components/ui";
import { PayoutActions } from "@/components/billing";

export const metadata = { title: "Billing" };

const PAYOUT_STATUS = {
  draft: { label: "To approve", tone: "amber" },
  approved: { label: "Approved, to pay", tone: "indigo" },
  paid: { label: "Paid", tone: "green" },
} as const;

const hm = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const user = await requireUser();
  const { s = "" } = await searchParams;
  const finance = isFinance(user);
  const payouts = listPayouts(user, s || undefined);
  const invoices = canSeeInvoices(user) ? listInvoices(user) : [];
  const t = billingTotals(user);

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Special automation · billing"
        title={finance ? "Ticket invoices and payouts" : "Your ticket payouts"}
        sub={
          finance
            ? "When a ticket is resolved, FirmFlow drafts the client invoice and the worker's payout from the ticket's billing terms. Nothing is sent or paid from here: approve a payout, pay it the usual way, then record the reference."
            : "When a ticket you worked on is resolved, a payout statement is drafted for you. A partner approves it and records the payment."
        }
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ...(canSeeInvoices(user) ? [["Invoiced (before GST)", inr(t.invoiced), `${t.invoices} draft invoice${t.invoices === 1 ? "" : "s"}`]] : []),
          ["Payouts to approve", inr(t.toApprove), "Drafted on resolve"],
          ["Approved, to pay", inr(t.toPay), "Pay outside FirmFlow"],
          ["Paid", inr(t.paid), "With payment reference"],
        ].map(([k, v, sub]) => (
          <div key={k} className="rounded-2xl border border-slate-200 bg-white/90 px-5 py-4 shadow-sm backdrop-blur">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{k}</dt>
            <dd className="mt-1 text-2xl font-extrabold tracking-tight">{v}</dd>
            <dd className="text-xs text-slate-500">{sub}</dd>
          </div>
        ))}
      </dl>

      <Card className="overflow-hidden">
        <CardTitle>Worker payouts</CardTitle>
        <div className="border-b border-slate-100 px-5 py-3">
          <Tabs
            active={s || "all"}
            tabs={[
              { key: "all", label: "All", href: "/billing" },
              { key: "draft", label: "To approve", href: "/billing?s=draft" },
              { key: "approved", label: "To pay", href: "/billing?s=approved" },
              { key: "paid", label: "Paid", href: "/billing?s=paid" },
            ]}
          />
        </div>
        {payouts.length === 0 ? (
          <Empty>No payouts here. They appear when a ticket with a worker payout is resolved.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {payouts.map((p) => (
              <li key={p.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[1.6fr_1fr_auto] lg:items-center">
                <div className="min-w-0">
                  <Link href={`/billing/payouts/${p.id}`} className="font-semibold hover:underline">
                    {p.number} · {p.worker_name}
                  </Link>
                  <p className="text-sm text-slate-600">
                    <Link href={`/tickets/${p.ticket_id}`} className="hover:underline">
                      {p.ticket_title}
                    </Link>{" "}
                    · {p.client_name}
                  </p>
                </div>
                <div className="text-sm">
                  <p className="font-mono font-bold">{inr(p.amount)}</p>
                  <p className="text-xs text-slate-500">
                    {p.basis === "hourly" ? `${hm(p.minutes)} at ${inr(p.rate)}/h` : BASIS_LABEL[p.basis]}
                    {p.status === "paid" && ` · paid ${fmtDate(p.paid_on)} · ${p.pay_ref}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Badge tone={PAYOUT_STATUS[p.status].tone}>{PAYOUT_STATUS[p.status].label}</Badge>
                  {finance && p.status !== "paid" && <PayoutActions id={p.id} status={p.status} amount={p.amount} own={p.user_id === user.id} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canSeeInvoices(user) && (
        <Card className="overflow-hidden">
          <CardTitle aside={<span className="text-xs text-slate-500">Drafts · nothing is sent to clients</span>}>Client invoices</CardTitle>
          {invoices.length === 0 ? (
            <Empty>No invoices yet. They are drafted when a billable ticket is resolved.</Empty>
          ) : (
            <ul className="divide-y divide-slate-100">
              {invoices.map((i) => (
                <li key={i.id}>
                  <Link href={`/billing/invoices/${i.id}`} className="grid gap-2 px-5 py-3.5 hover:bg-slate-50 sm:grid-cols-[1.6fr_1fr_auto] sm:items-center">
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {i.number} · {i.client_name}
                      </span>
                      <span className="block truncate text-xs text-slate-500">{i.description}</span>
                    </span>
                    <span className="font-mono text-sm">
                      {inr(i.amount)} + {inr(gstOf(i))} GST
                    </span>
                    <span className="text-xs text-slate-500">{fmtTime(i.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
