import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { getInvoice, gstOf } from "@/lib/billing";
import { fmtTime, inr } from "@/lib/format";
import { PrintButton } from "@/components/billing";

export const metadata = { title: "Invoice draft" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  let i;
  try {
    i = getInvoice(user, Number((await params).id));
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const gst = gstOf(i);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/billing" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← Billing
        </Link>
        <PrintButton />
      </div>
      <article className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10 print:border-0 print:shadow-none">
        <p className="absolute right-6 top-6 rotate-6 rounded border-2 border-rose-400 px-2 py-0.5 font-mono text-xs font-bold uppercase tracking-widest text-rose-500">
          Draft
        </p>
        <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Invoice draft · not a tax invoice until issued</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{i.number}</h1>
        <p className="mt-1 text-sm text-slate-600">Drafted {fmtTime(i.created_at)} by {i.created_by_name}</p>
        <div className="mt-8 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">Bill to</p>
            <p className="mt-1 font-bold">{i.client_name}</p>
            {i.client_gstin && <p className="font-mono text-sm">GSTIN {i.client_gstin}</p>}
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">For</p>
            <p className="mt-1">
              <Link href={`/tickets/${i.ticket_id}`} className="font-bold hover:underline print:no-underline">
                {i.ticket_title}
              </Link>
            </p>
          </div>
        </div>
        <table className="mt-8 w-full text-sm">
          <thead className="border-b border-slate-200 text-left font-mono text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-3 pr-4">{i.description}</td>
              <td className="py-3 text-right font-mono">{inr(i.amount)}</td>
            </tr>
            <tr>
              <td className="py-3 pr-4 text-slate-600">GST at {i.gst_rate}% (CGST + SGST or IGST, as applicable)</td>
              <td className="py-3 text-right font-mono">{inr(gst)}</td>
            </tr>
          </tbody>
          <tfoot className="border-t-2 border-slate-900">
            <tr>
              <td className="py-3 font-bold">Total</td>
              <td className="py-3 text-right font-mono text-lg font-extrabold">{inr(i.amount + gst)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="mt-8 text-xs text-slate-500">
          Drafted by FirmFlow from the ticket&apos;s billing terms. Issue it from your accounting software with the firm&apos;s GSTIN, SAC code and place of supply.
        </p>
      </article>
    </div>
  );
}
