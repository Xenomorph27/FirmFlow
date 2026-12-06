"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { call } from "@/lib/client";
import { inr } from "@/lib/format";
import { STAGE_ROLE_LABEL, type StageDef, type StageRole } from "@/lib/blueprints";
import {
  CHECK_STATES,
  TEMPLATE,
  annualFee,
  pendingItems,
  reminderText,
  type ChecklistValue,
  type Field,
  type FormData,
  type TemplateKey,
} from "@/lib/templates";
import { buttonClass, inputClass } from "./ui";
import { ErrorLine, useAction } from "./useAction";

const TONE: Record<string, string> = {
  slate: "border-slate-300 bg-slate-100 text-slate-700",
  green: "border-emerald-300 bg-emerald-50 text-emerald-800",
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  red: "border-rose-300 bg-rose-50 text-rose-800",
};

/** Draws any template from its definition and runs the draft → submit → sign-off workflow. */
export function FormEditor({
  id,
  template,
  status,
  initial,
  clientName,
  period,
  canApprove,
  canReopen,
  canDelete,
  signer,
}: {
  signer: string;
  id: number;
  template: TemplateKey;
  status: string;
  initial: FormData;
  clientName: string;
  period: string;
  canApprove: boolean;
  canReopen: boolean;
  canDelete: boolean;
}) {
  const t = TEMPLATE[template];
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [data, setData] = useState<FormData>(initial);
  const [dirty, setDirty] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState("");
  const editable = status === "draft" || status === "returned";

  const set = (key: string, value: unknown) => {
    setData((d) => ({ ...d, [key]: value }));
    setDirty(true);
    setSaved("");
  };
  const act = (action: string, extra: object = {}) =>
    run(() => call(`/api/forms/${id}`, "PATCH", { action, ...(editable ? { data } : {}), ...extra })).then((ok) => {
      if (ok) {
        setDirty(false);
        if (action === "save") setSaved("Draft saved.");
        if (action === "return") setReturning(false);
      }
    });

  return (
    <div className="space-y-6">
      {t.sections.map((s) => (
        <section key={s.title} className="rounded-2xl border border-slate-200 bg-white/90 shadow-sm backdrop-blur">
          <header className="border-b border-slate-100 px-5 py-3.5">
            <h2 className="font-bold">{s.title}</h2>
            {s.description && <p className="mt-0.5 text-sm text-slate-600">{s.description}</p>}
          </header>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            {s.fields.map((f) => (
              <FieldInput key={f.key} field={f} value={data[f.key]} onChange={(v) => set(f.key, v)} disabled={!editable} />
            ))}
          </div>
        </section>
      ))}

      {template === "engagement_letter" && (
        <p className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-sm">
          Yearly fee from the schedule: <b className="font-mono">{inr(annualFee(data))}</b> + GST
        </p>
      )}
      {template === "doc_checklist" && <Reminder data={data} clientName={clientName} period={period} signer={signer} />}

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
        <div className="mr-auto min-w-0 text-sm">
          <ErrorLine error={error} />
          {saved && <span className="font-medium text-emerald-700">{saved}</span>}
          {dirty && !saved && editable && <span className="text-slate-500">Unsaved changes</span>}
        </div>
        {canDelete && (
          <button
            disabled={busy}
            onClick={() => {
              if (confirm("Delete this form? This can't be undone.")) run(() => call(`/api/forms/${id}`, "DELETE")).then((ok) => ok && router.push("/templates"));
            }}
            className={buttonClass.red}
          >
            Delete
          </button>
        )}
        {editable && (
          <>
            <button disabled={busy} onClick={() => act("save")} className={buttonClass.ghost}>
              Save draft
            </button>
            <button disabled={busy} onClick={() => act("submit")} className={buttonClass.primary}>
              Submit for sign-off
            </button>
          </>
        )}
        {status === "submitted" && canApprove && !returning && (
          <>
            <button disabled={busy} onClick={() => setReturning(true)} className={buttonClass.red}>
              Return
            </button>
            <button disabled={busy} onClick={() => act("approve")} className={buttonClass.green}>
              {t.approveLabel.split(": ")[1] ?? "Sign off"}
            </button>
          </>
        )}
        {status === "submitted" && canApprove && returning && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              act("return", { reason });
            }}
            className="flex w-full flex-wrap gap-2 sm:w-auto"
          >
            <input autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What needs fixing?" className={`${inputClass} !mt-0 sm:w-72`} />
            <button type="button" onClick={() => setReturning(false)} className={buttonClass.ghost}>
              Cancel
            </button>
            <button disabled={busy} className={buttonClass.red}>
              Return
            </button>
          </form>
        )}
        {status === "submitted" && !canApprove && <span className="text-sm text-slate-600">Waiting for: {t.approveLabel.split(":")[0]}</span>}
        {status === "approved" && canReopen && (
          <button disabled={busy} onClick={() => act("reopen")} className={buttonClass.ghost}>
            Reopen for changes
          </button>
        )}
      </div>
    </div>
  );
}

function FieldInput({ field: f, value, onChange, disabled }: { field: Field; value: unknown; onChange: (v: unknown) => void; disabled: boolean }) {
  const wide = f.type === "checklist" || f.type === "table" || f.type === "textarea" || ("wide" in f && f.wide);
  const label = (
    <span className="block text-sm font-semibold text-slate-800">
      {f.label}
      {f.hint && <span className="ml-1.5 font-normal text-slate-500">{f.hint}</span>}
    </span>
  );
  const cls = `${inputClass} disabled:bg-slate-50 disabled:text-slate-700`;

  switch (f.type) {
    case "checklist":
      return (
        <div className={wide ? "sm:col-span-2" : ""}>
          {label}
          <Checklist field={f} value={(value ?? {}) as ChecklistValue} onChange={onChange} disabled={disabled} />
        </div>
      );
    case "table":
      return (
        <div className="sm:col-span-2">
          {label}
          <Table field={f} value={(value ?? []) as Record<string, string | number>[]} onChange={onChange} disabled={disabled} />
        </div>
      );
    case "select":
      return (
        <label className="block">
          {label}
          <select disabled={disabled} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className={cls}>
            <option value="">—</option>
            {f.options.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      );
    case "textarea":
      return (
        <label className="block sm:col-span-2">
          {label}
          <textarea disabled={disabled} rows={3} value={String(value ?? "")} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className={cls} />
        </label>
      );
    default:
      return (
        <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
          {label}
          <input
            disabled={disabled}
            type={f.type}
            value={String(value ?? "")}
            placeholder={f.placeholder}
            onChange={(e) => onChange(f.upper ? e.target.value.toUpperCase() : e.target.value)}
            className={`${cls} ${f.mono ? "font-mono tracking-wide" : ""}`}
          />
        </label>
      );
  }
}

function Checklist({
  field,
  value,
  onChange,
  disabled,
}: {
  field: Extract<Field, { type: "checklist" }>;
  value: ChecklistValue;
  onChange: (v: ChecklistValue) => void;
  disabled: boolean;
}) {
  const states = CHECK_STATES[field.states];
  const left = pendingItems(field, value).length;
  return (
    <div className="mt-1.5 overflow-hidden rounded-xl border border-slate-200">
      <ul className="divide-y divide-slate-100">
        {field.items.map((it) => {
          const cur = value[it] ?? { s: "pending" };
          return (
            <li key={it} className="grid gap-2 px-3.5 py-2.5 md:grid-cols-[1fr_auto] md:items-center">
              <div className="min-w-0">
                <p className={`text-sm ${cur.s === "na" ? "text-slate-400 line-through" : "text-slate-900"}`}>{it}</p>
                {(cur.s === "issue" || cur.n) && (
                  <input
                    disabled={disabled}
                    value={cur.n ?? ""}
                    onChange={(e) => onChange({ ...value, [it]: { ...cur, n: e.target.value } })}
                    placeholder={cur.s === "issue" ? "What's the issue?" : "Note"}
                    className="mt-1.5 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm disabled:bg-slate-50"
                  />
                )}
              </div>
              <div role="radiogroup" aria-label={it} className="flex flex-wrap gap-1">
                {states.map((s) => {
                  const on = cur.s === s.value;
                  return (
                    <button
                      key={s.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={disabled}
                      onClick={() => onChange({ ...value, [it]: { ...cur, s: s.value } })}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                        on ? TONE[s.tone] : "border-transparent text-slate-500 hover:bg-slate-100"
                      } disabled:cursor-default`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-slate-100 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-600">
        {left === 0 ? "Nothing left open" : `${left} of ${field.items.length} still open`}
      </p>
    </div>
  );
}

function Table({
  field,
  value,
  onChange,
  disabled,
}: {
  field: Extract<Field, { type: "table" }>;
  value: Record<string, string | number>[];
  onChange: (v: Record<string, string | number>[]) => void;
  disabled: boolean;
}) {
  const blank = Object.fromEntries(field.columns.map((c) => [c.key, c.type === "number" ? 0 : ""]));
  const edit = (i: number, k: string, v: string) => onChange(value.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="mt-1.5 overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
          <tr>
            {field.columns.map((c) => (
              <th key={c.key} className="px-3 py-2">
                {c.label}
              </th>
            ))}
            <th className="w-10" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {value.map((r, i) => (
            <tr key={i}>
              {field.columns.map((c) => (
                <td key={c.key} className="px-2 py-1.5">
                  <input
                    disabled={disabled}
                    type={c.type}
                    min={c.type === "number" ? 0 : undefined}
                    value={String(r[c.key] ?? "")}
                    onChange={(e) => edit(i, c.key, e.target.value)}
                    className={`w-full rounded-md border border-slate-200 px-2 py-1.5 disabled:bg-slate-50 ${c.type === "number" ? "text-right font-mono" : ""}`}
                  />
                </td>
              ))}
              <td className="pr-2 text-center">
                {!disabled && (
                  <button type="button" aria-label="Remove row" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded px-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700">
                    ×
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled && (
        <button type="button" onClick={() => onChange([...value, blank])} className="w-full border-t border-slate-100 px-3 py-2 text-left text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
          + Add a row
        </button>
      )}
    </div>
  );
}

/** Draft reminder from what's still missing. FirmFlow doesn't send it: copy it into email or WhatsApp. */
function Reminder({ data, clientName, period, signer }: { data: FormData; clientName: string; period: string; signer: string }) {
  const text = useMemo(() => reminderText(data, clientName, period, signer), [data, clientName, period, signer]);
  const [copied, setCopied] = useState(false);
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Reminder to the client (draft)</h2>
        {text && (
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
            className={`${buttonClass.ghost} !px-3 !py-1.5 text-xs`}
          >
            {copied ? "Copied" : "Copy text"}
          </button>
        )}
      </div>
      {data.remind_on ? <p className="mt-1 text-sm text-amber-900">Remind on {String(data.remind_on)}. FirmFlow doesn&apos;t send it; copy it into email or WhatsApp.</p> : <p className="mt-1 text-sm text-amber-900">FirmFlow doesn&apos;t send it; copy it into email or WhatsApp.</p>}
      {text ? (
        <pre className="mt-3 whitespace-pre-wrap rounded-xl border border-amber-200 bg-white p-4 font-sans text-sm text-slate-800">{text}</pre>
      ) : (
        <p className="mt-3 text-sm font-semibold text-emerald-800">Every document is in. No reminder needed.</p>
      )}
    </section>
  );
}

/** Start a form for a client (or open the review checklist for a filing). */
export function NewForm({
  templates,
  clients,
  clientId,
  complianceId,
  label = "Start",
  compact = false,
}: {
  templates: { key: TemplateKey; title: string; hasPeriod: boolean }[];
  clients?: { id: number; name: string }[];
  clientId?: number;
  complianceId?: number;
  label?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const { busy, error, setError } = useAction();
  const [template, setTemplate] = useState<TemplateKey>(templates[0]?.key);
  const [client, setClient] = useState(clientId ? String(clientId) : "");
  const [period, setPeriod] = useState("");
  const [working, setWorking] = useState(false);
  const t = templates.find((x) => x.key === template);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setWorking(true);
    setError("");
    try {
      const { id } = await call<{ id: number }>("/api/forms", "POST", { template, clientId: Number(client) || undefined, complianceId, period });
      router.push(`/forms/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setWorking(false);
    }
  }

  if (compact)
    return (
      <form onSubmit={start}>
        <button disabled={busy || working} className={buttonClass.dark}>
          {working ? "Opening…" : label}
        </button>
        <ErrorLine error={error} />
      </form>
    );

  return (
    <form onSubmit={start} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr_0.8fr_auto] sm:items-end">
        <label className="block text-sm font-medium">
          Template
          <select value={template} onChange={(e) => setTemplate(e.target.value as TemplateKey)} className={inputClass}>
            {templates.map((x) => (
              <option key={x.key} value={x.key}>
                {x.title}
              </option>
            ))}
          </select>
        </label>
        {clients ? (
          <label className="block text-sm font-medium">
            Client
            <select required value={client} onChange={(e) => setClient(e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span />
        )}
        <label className="block text-sm font-medium">
          Period
          <input
            required={t?.hasPeriod}
            disabled={!t?.hasPeriod}
            value={t?.hasPeriod ? period : ""}
            onChange={(e) => setPeriod(e.target.value)}
            placeholder={t?.hasPeriod ? "FY 2026-27" : "Not needed"}
            className={inputClass}
          />
        </label>
        <button disabled={working} className={buttonClass.primary}>
          {working ? "Starting…" : label}
        </button>
      </div>
      <ErrorLine error={error} />
    </form>
  );
}

/** Edit a recurring workflow blueprint: stages, who does each, and days from the due date. */
export function BlueprintEditor({ bpKey, enabled, stages: initial }: { bpKey: string; enabled: boolean; stages: StageDef[] }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const [stages, setStages] = useState(initial);
  const edit = (i: number, patch: Partial<StageDef>) => setStages((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setStages((s) => {
      const j = i + by;
      if (j < 0 || j >= s.length) return s;
      const c = [...s];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });

  if (!open)
    return (
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => run(() => call(`/api/blueprints/${bpKey}`, "PATCH", { enabled: !enabled }))} className={`${buttonClass.ghost} !px-3 !py-1.5 text-xs`}>
          {enabled ? "Switch off" : "Switch on"}
        </button>
        <button onClick={() => setOpen(true)} className={`${buttonClass.dark} !px-3 !py-1.5 text-xs`}>
          Edit stages
        </button>
        <ErrorLine error={error} />
      </div>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => call(`/api/blueprints/${bpKey}`, "PATCH", { stages })).then((ok) => ok && setOpen(false));
      }}
      className="mt-3 w-full space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4"
    >
      {stages.map((s, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[auto_1fr_9rem_7rem_auto] sm:items-center">
          <span className="font-mono text-xs text-slate-500">{i + 1}</span>
          <input aria-label="Stage" required value={s.title} onChange={(e) => edit(i, { title: e.target.value })} className={`${inputClass} !mt-0`} />
          <select aria-label="Done by" value={s.role} onChange={(e) => edit(i, { role: e.target.value as StageRole })} className={`${inputClass} !mt-0`}>
            {(Object.keys(STAGE_ROLE_LABEL) as StageRole[]).map((r) => (
              <option key={r} value={r}>
                {STAGE_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <input
            aria-label="Days from due date"
            type="number"
            min={-90}
            max={30}
            value={s.offset}
            onChange={(e) => edit(i, { offset: Number(e.target.value) })}
            className={`${inputClass} !mt-0 font-mono`}
          />
          <span className="flex gap-1">
            <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="rounded px-1.5 text-slate-500 hover:bg-white">
              ↑
            </button>
            <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="rounded px-1.5 text-slate-500 hover:bg-white">
              ↓
            </button>
            <button type="button" aria-label="Remove stage" onClick={() => setStages((x) => x.filter((_, j) => j !== i))} className="rounded px-1.5 text-rose-600 hover:bg-white">
              ×
            </button>
          </span>
        </div>
      ))}
      <p className="text-xs text-slate-600">Last box: days from the filing&apos;s due date (−5 = five days before). Filings already under way keep their stages.</p>
      <ErrorLine error={error} />
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" onClick={() => setStages((x) => [...x, { title: "", role: "preparer", offset: 0 }])} className={`${buttonClass.ghost} !px-3 !py-1.5 text-xs`}>
          + Add a stage
        </button>
        <span className="flex gap-2">
          <button type="button" onClick={() => (setStages(initial), setOpen(false))} className={buttonClass.ghost}>
            Cancel
          </button>
          <button disabled={busy} className={buttonClass.primary}>
            {busy ? "Saving…" : "Save blueprint"}
          </button>
        </span>
      </div>
    </form>
  );
}
