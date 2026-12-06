"use client";

import { useState } from "react";
import { call } from "@/lib/client";
import { inr, today } from "@/lib/format";
import { buttonClass, inputClass } from "./ui";
import { ErrorLine, useAction } from "./useAction";

export type Terms = { client_billing: string; client_amount: number | string; worker_basis: string; worker_amount: number | string };

/** Client charge and worker payout for a ticket. Controlled, so the new-ticket form can prefill the assignee's rate. */
export function BillingFields({ value, onChange, showClient = true }: { value: Terms; onChange: (t: Terms) => void; showClient?: boolean }) {
  const set = (k: keyof Terms, v: string) => onChange({ ...value, [k]: v });
  const row = (
    title: string,
    basisKey: "client_billing" | "worker_basis",
    amountKey: "client_amount" | "worker_amount",
    noneLabel: string,
    hint: string,
  ) => (
    <fieldset className="rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Worked out
          <select name={basisKey} value={value[basisKey]} onChange={(e) => set(basisKey, e.target.value)} className={inputClass}>
            <option value="hourly">Per hour logged</option>
            <option value="fixed">Fixed amount</option>
            <option value="none">{noneLabel}</option>
          </select>
        </label>
        <label className="block text-sm font-medium">
          {value[basisKey] === "hourly" ? "₹ per hour" : "₹ amount"}
          <input
            name={amountKey}
            type="number"
            min={0}
            step={50}
            disabled={value[basisKey] === "none"}
            value={value[basisKey] === "none" ? "" : value[amountKey]}
            onChange={(e) => set(amountKey, e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </label>
      </div>
      <p className="mt-2 text-xs text-slate-500">{hint}</p>
    </fieldset>
  );
  return (
    <div className={`grid gap-4 ${showClient ? "md:grid-cols-2" : ""}`}>
      {showClient && row("Charge to the client", "client_billing", "client_amount", "Not billed", "Drafted as an invoice (plus 18% GST) when the ticket is resolved.")}
      {row("Pay the worker", "worker_basis", "worker_amount", "Not paid separately", "Drafted as a payout statement for the assignee when the ticket is resolved.")}
    </div>
  );
}

/** Edit a ticket's billing terms before it is resolved. */
export function TermsEditor({ id, initial }: { id: number; initial: Terms }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [terms, setTerms] = useState(initial);
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className={`${buttonClass.ghost} !px-3 !py-1.5 text-xs`}>
        Change billing
      </button>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => call(`/api/tickets/${id}/terms`, "PATCH", terms)).then((ok) => ok && setOpen(false));
      }}
      className="mt-3 w-full space-y-3"
    >
      <BillingFields value={terms} onChange={setTerms} />
      <ErrorLine error={error} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => (setTerms(initial), setOpen(false))} className={buttonClass.ghost}>
          Cancel
        </button>
        <button disabled={busy} className={buttonClass.primary}>
          Save billing
        </button>
      </div>
    </form>
  );
}

/** Partner / admin: adjust, approve, and record payment of a worker payout. */
export function PayoutActions({ id, status, amount, own }: { id: number; status: string; amount: number; own: boolean }) {
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<"" | "adjust" | "paid">("");
  const [value, setValue] = useState(String(amount));
  const [paidOn, setPaidOn] = useState(today());
  const [ref, setRef] = useState("");
  const act = (action: string, extra: object = {}) => run(() => call(`/api/payouts/${id}`, "PATCH", { action, ...extra })).then((ok) => ok && setMode(""));
  const small = "!px-3 !py-1.5 text-xs";

  if (mode === "adjust")
    return (
      <form onSubmit={(e) => (e.preventDefault(), act("adjust", { amount: value }))} className="flex flex-wrap items-center justify-end gap-2">
        <input aria-label="Amount in rupees" type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} !mt-0 w-32 font-mono`} />
        <button type="button" onClick={() => setMode("")} className={`${buttonClass.ghost} ${small}`}>
          Cancel
        </button>
        <button disabled={busy} className={`${buttonClass.dark} ${small}`}>
          Save
        </button>
        <ErrorLine error={error} />
      </form>
    );
  if (mode === "paid")
    return (
      <form onSubmit={(e) => (e.preventDefault(), act("paid", { paidOn, ref }))} className="flex flex-wrap items-center justify-end gap-2">
        <input aria-label="Paid on" type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={`${inputClass} !mt-0 w-40`} />
        <input aria-label="Payment reference" required value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / cheque no." className={`${inputClass} !mt-0 w-40`} />
        <button type="button" onClick={() => setMode("")} className={`${buttonClass.ghost} ${small}`}>
          Cancel
        </button>
        <button disabled={busy} className={`${buttonClass.green} ${small}`}>
          Record payment
        </button>
        <ErrorLine error={error} />
      </form>
    );
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {status === "draft" && (
        <button onClick={() => setMode("adjust")} className={`${buttonClass.ghost} ${small}`}>
          Adjust
        </button>
      )}
      {status === "draft" && !own && (
        <button disabled={busy} onClick={() => act("approve")} className={`${buttonClass.dark} ${small}`}>
          Approve {inr(amount)}
        </button>
      )}
      {status === "approved" && !own && (
        <>
          <button disabled={busy} onClick={() => act("unapprove")} className={`${buttonClass.ghost} ${small}`}>
            Back to draft
          </button>
          <button onClick={() => setMode("paid")} className={`${buttonClass.green} ${small}`}>
            Mark paid
          </button>
        </>
      )}
      {own && status !== "paid" && <span className="text-xs text-slate-500">Another partner approves your own payout</span>}
      <ErrorLine error={error} />
    </div>
  );
}

export function PrintButton() {
  return (
    <button onClick={() => window.print()} className={`${buttonClass.dark} print:hidden`}>
      Print / save as PDF
    </button>
  );
}
