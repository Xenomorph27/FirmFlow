"use client";

import { useState } from "react";
import { call } from "@/lib/client";
import type { Rule } from "@/lib/compliance/rules";
import { buttonClass, inputClass } from "./ui";
import { ErrorLine, useAction } from "./useAction";

/** Inline editor for one rule's due-date settings. Saving moves every open item that follows the rule. */
export function RuleEditor({ rule }: { rule: Rule }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({
    title: rule.title,
    applies: rule.applies,
    due_day: String(rule.due_day),
    due_months: String(rule.due_months),
    last_day: rule.last_day === null ? "" : String(rule.last_day),
    last_months: rule.last_months === null ? "" : String(rule.last_months),
    agm_days: String(rule.agm_days),
    event_days: String(rule.event_days),
    notes: rule.notes,
  });
  const set = (k: keyof typeof v, val: string) => setV((o) => ({ ...o, [k]: val }));
  const save = (extra: object = {}) =>
    run(() => call(`/api/rules/${rule.key}`, "PATCH", { ...v, ...extra })).then((ok) => ok && setOpen(false));
  const toggle = () => run(() => call(`/api/rules/${rule.key}`, "PATCH", { enabled: !rule.enabled }));

  const num = (k: keyof typeof v, label: string, props: { min: number; max: number; placeholder?: string }) => (
    <label className="block text-xs font-semibold text-slate-700">
      {label}
      <input type="number" {...props} value={v[k]} onChange={(e) => set(k, e.target.value)} className={`${inputClass} font-mono`} />
    </label>
  );
  const periodic = ["monthly", "monthly_qrmp", "quarterly", "half_yearly"].includes(rule.frequency);

  if (!open)
    return (
      <div className="flex flex-wrap justify-end gap-2 lg:min-w-40">
        <button disabled={busy} onClick={toggle} className={`${buttonClass.ghost} !px-3 !py-1.5 text-xs`}>
          {rule.enabled ? "Switch off" : "Switch on"}
        </button>
        <button onClick={() => setOpen(true)} className={`${buttonClass.dark} !px-3 !py-1.5 text-xs`}>
          Edit
        </button>
        <ErrorLine error={error} />
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 text-left lg:col-span-4"
    >
      <label className="block text-xs font-semibold text-slate-700">
        Name shown on the calendar
        <input value={v.title} onChange={(e) => set("title", e.target.value)} className={inputClass} />
      </label>
      <div className="grid gap-3 sm:grid-cols-4">
        {periodic && num("due_day", "Due day of month", { min: 1, max: 31 })}
        {periodic && num("due_months", "Months after the period", { min: 0, max: 12 })}
        {periodic && num("last_day", "Last period: day", { min: 1, max: 31, placeholder: "same" })}
        {periodic && num("last_months", "Last period: months", { min: 0, max: 12, placeholder: "same" })}
        {rule.frequency === "annual" && num("due_day", "Due day", { min: 1, max: 31 })}
        {rule.frequency === "annual" && num("due_months", "Months after 31 March", { min: 0, max: 12 })}
        {rule.frequency === "agm" && num("agm_days", "Days from AGM (minus = before)", { min: -365, max: 365 })}
        {rule.frequency === "event" && num("event_days", "Days after the event", { min: 0, max: 365 })}
      </div>
      <label className="block text-xs font-semibold text-slate-700">
        Applies when (conditions joined by &amp;)
        <input value={v.applies} onChange={(e) => set("applies", e.target.value)} className={`${inputClass} font-mono text-sm`} />
        <span className="mt-1 block font-normal text-slate-500">
          e.g. <code>tds</code>, <code>gst_scheme=monthly|qrmp &amp; gst_annual</code>, <code>entity_type!=company</code>. Empty = every client.
        </span>
      </label>
      <label className="block text-xs font-semibold text-slate-700">
        Notes
        <input value={v.notes} onChange={(e) => set("notes", e.target.value)} className={inputClass} />
      </label>
      <ErrorLine error={error} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className={buttonClass.ghost}>
          Cancel
        </button>
        <button disabled={busy} className={buttonClass.primary}>
          {busy ? "Updating calendars…" : "Save and update every client"}
        </button>
      </div>
    </form>
  );
}

/** Notify an extension: pick a filing and the period it covers, then the new date. */
export function ExtensionForm({ rules }: { rules: { key: string; title: string }[] }) {
  const { busy, error, run, setError } = useAction();
  const [ruleKey, setRuleKey] = useState("");
  const [periods, setPeriods] = useState<string[]>([]);
  const [period, setPeriod] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [reason, setReason] = useState("");
  const [done, setDone] = useState("");

  async function pickRule(key: string) {
    setRuleKey(key);
    setPeriod("");
    setPeriods([]);
    if (!key) return;
    try {
      const { periods } = await call<{ periods: string[] }>(`/api/rules/${key}`, "GET");
      setPeriods(periods);
      setPeriod(periods[0] ?? "");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setDone("");
        run(() => call("/api/rules/overrides", "POST", { ruleKey, period, dueDate, reason })).then((ok) => {
          if (ok) {
            setDone(`Extension recorded. Every open ${rules.find((r) => r.key === ruleKey)?.title} for ${period} now falls due on ${dueDate}.`);
            setReason("");
          }
        });
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 md:grid-cols-[1.4fr_1fr_0.8fr]">
        <label className="block text-sm font-medium">
          Filing
          <select required value={ruleKey} onChange={(e) => pickRule(e.target.value)} className={inputClass}>
            <option value="">Choose a filing…</option>
            {rules.map((r) => (
              <option key={r.key} value={r.key}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Period
          <select required value={period} onChange={(e) => setPeriod(e.target.value)} className={inputClass} disabled={!periods.length}>
            {!periods.length && <option value="">{ruleKey ? "No open items" : "Pick a filing first"}</option>}
            {periods.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          New due date
          <input required type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
        </label>
      </div>
      <label className="block text-sm font-medium">
        Notification / circular reference
        <input required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. CBIC notification no. 12/2026-CT dated …" className={inputClass} />
      </label>
      <ErrorLine error={error} />
      {done && <p className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800">{done}</p>}
      <div className="flex justify-end">
        <button disabled={busy || !period} className={buttonClass.primary}>
          {busy ? "Applying…" : "Apply extension to every client"}
        </button>
      </div>
    </form>
  );
}

export function RemoveOverride({ id }: { id: number }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button disabled={busy} onClick={() => run(() => call(`/api/rules/overrides/${id}`, "DELETE"))} className={`${buttonClass.red} !px-3 !py-1.5 text-xs`}>
        Withdraw
      </button>
      <ErrorLine error={error} />
    </>
  );
}
