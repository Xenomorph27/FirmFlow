import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { BASIS_LABEL, getPayout, isFinance } from "@/lib/billing";
import { fmtDate, fmtTime, inr } from "@/lib/format";
import { Badge } from "@/components/ui";
import { PayoutActions, PrintButton } from "@/components/billing";

export const metadata = { title: "Payout statement" };

const STATUS = {
  draft: { label: "Awaiting approval", tone: "amber" },
  approved: { label: "Approved, to pay", tone: "indigo" },
  paid: { label: "Paid", tone: "green" },
} as const;

export default async function PayoutPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  let p;
  try {
    p = getPayout(user, Number((await params).id));
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const hours = p.minutes / 60;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/billing" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← Billing
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {isFinance(user) && p.status !== "paid" && <PayoutActions id={p.id} status={p.status} amount={p.amount} own={p.user_id === user.id} />}
          <PrintButton />
        </div>
      </div>
      <article className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10 print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Payout statement</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{p.number}</h1>
            <p className="mt-1 text-sm text-slate-600">Drafted {fmtTime(p.created_at)}</p>
          </div>
          <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
        </div>
        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Paid to</p>
            <p className="mt-1 font-bold">{p.worker_name}</p>
            <p className="text-sm text-slate-600">{p.worker_email}</p>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">For work on</p>
            <p className="mt-1">
              <Link href={`/tickets/${p.ticket_id}`} className="font-bold hover:underline print:no-underline">
                {p.ticket_title}
              </Link>
            </p>
            <p className="text-sm text-slate-600">{p.client_name}</p>
          </div>
        </div>
        <table className="mt-8 w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-3 text-slate-600">Basis</td>
              <td className="py-3 text-right">{BASIS_LABEL[p.basis]}</td>
            </tr>
            {p.basis === "hourly" && (
              <>
                <tr>
                  <td className="py-3 text-slate-600">Time logged on the ticket</td>
                  <td className="py-3 text-right font-mono">
                    {Math.floor(p.minutes / 60)}h {p.minutes % 60}m ({hours.toFixed(2)} h)
                  </td>
                </tr>
                <tr>
                  <td className="py-3 text-slate-600">Rate</td>
                  <td className="py-3 text-right font-mono">{inr(p.rate)} per hour</td>
                </tr>
              </>
            )}
          </tbody>
          <tfoot className="border-t-2 border-slate-900">
            <tr>
              <td className="py-3 font-bold">Amount payable</td>
              <td className="py-3 text-right font-mono text-lg font-extrabold">{inr(p.amount)}</td>
            </tr>
          </tfoot>
        </table>
        <div className="mt-6 grid gap-2 text-sm text-slate-600">
          {p.approved_by_name && <p>Approved by {p.approved_by_name}</p>}
          {p.status === "paid" && (
            <p>
              Paid on {fmtDate(p.paid_on)} · reference <span className="font-mono">{p.pay_ref}</span>
            </p>
          )}
        </div>
        <p className="mt-8 text-xs text-slate-500">FirmFlow records payouts; it doesn&apos;t make payments. Any TDS on the payout is worked out separately.</p>
      </article>
    </div>
  );
}
