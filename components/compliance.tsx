"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { call } from "@/lib/client";
import { today } from "@/lib/format";
import { buttonClass, inputClass } from "./ui";
import { ErrorLine, useAction } from "./useAction";

type Person = { id: number; name: string };
type ProfileValues = Record<string, string | number | null>;

const CHECKS: { key: string; label: string; hint: string; group: string }[] = [
  { key: "gst_annual", label: "GSTR-9 annual return", hint: "Turnover above ₹2 crore", group: "GST" },
  { key: "gst_9c", label: "GSTR-9C reconciliation", hint: "Turnover above ₹5 crore", group: "GST" },
  { key: "gst_lut", label: "LUT renewal", hint: "Exports without paying IGST", group: "GST" },
  { key: "gst_iff", label: "IFF (QRMP)", hint: "Uploads invoices in months 1-2", group: "GST" },
  { key: "tds", label: "TDS / TCS", hint: "Monthly deposit, quarterly statements", group: "Income tax" },
  { key: "advance_tax", label: "Advance tax", hint: "Four instalments", group: "Income tax" },
  { key: "sft", label: "SFT (Form 61A)", hint: "Reports specified transactions", group: "Income tax" },
  { key: "statutory_audit", label: "Statutory audit", hint: "Audit completion before AGM", group: "Audit & books" },
  { key: "accounting", label: "Monthly books and MIS", hint: "Bookkeeping retainer", group: "Audit & books" },
  { key: "roc_deposits", label: "DPT-3", hint: "Return of deposits / loans", group: "Company (ROC)" },
  { key: "roc_msme", label: "MSME-1", hint: "Dues to MSEs over 45 days", group: "Company (ROC)" },
  { key: "payroll", label: "PF and ESI", hint: "Monthly contributions", group: "Payroll" },
  { key: "fema", label: "Foreign investment", hint: "FLA return; FC-GPR / FC-TRS on events", group: "FEMA / RBI" },
];

/** Create or edit a client's compliance profile. Saving regenerates the client's calendar. */
export function ProfileForm({
  clientId,
  initial,
  partners,
  managers,
  staff,
  onDone,
}: {
  clientId: number | null;
  initial: ProfileValues | null;
  partners: Person[];
  managers: Person[];
  staff: Person[];
  onDone?: () => void;
}) {
  const router = useRouter();
  const [v, setV] = useState<ProfileValues>(
    initial ?? {
      entity_type: "company",
      gst_scheme: "monthly",
      itr_type: "audit",
      lead_days: 10,
      agm_date: "09-30",
      gst_annual: 1,
      tds: 1,
      advance_tax: 1,
      statutory_audit: 1,
      partner_id: partners[0]?.id ?? null,
      manager_id: managers[0]?.id ?? null,
      staff_id: staff[0]?.id ?? null,
    },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: string, val: string | number | null) => setV((o) => ({ ...o, [k]: val }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { id } = await call<{ id: number }>(clientId ? `/api/clients/${clientId}` : "/api/clients", clientId ? "PUT" : "POST", v);
      if (clientId) {
        onDone?.();
        router.refresh();
      } else {
        router.push(`/clients/${id}`);
        router.refresh();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const select = (k: string, label: string, options: [string | number, string][], extra?: ReactNode) => (
    <label className="block text-sm font-medium">
      {label}
      <select value={String(v[k] ?? "")} onChange={(e) => set(k, e.target.value)} className={inputClass}>
        {options.map(([val, text]) => (
          <option key={val} value={val}>
            {text}
          </option>
        ))}
      </select>
      {extra}
    </label>
  );
  const groups = [...new Set(CHECKS.map((c) => c.group))];

  return (
    <form onSubmit={submit} className="space-y-6">
      {!clientId && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1.2fr_1fr]">
          <label className="block text-sm font-medium">
            Client name
            <input required maxLength={200} value={String(v.name ?? "")} onChange={(e) => set("name", e.target.value)} className={inputClass} />
          </label>
          <label className="block text-sm font-medium">
            GSTIN
            <input maxLength={15} value={String(v.gstin ?? "")} onChange={(e) => set("gstin", e.target.value)} className={`${inputClass} font-mono uppercase`} />
          </label>
          <label className="block text-sm font-medium">
            PAN
            <input maxLength={10} value={String(v.pan ?? "")} onChange={(e) => set("pan", e.target.value)} className={`${inputClass} font-mono uppercase`} />
          </label>
          <label className="block text-sm font-medium">
            CIN / LLPIN
            <input maxLength={21} value={String(v.cin ?? "")} onChange={(e) => set("cin", e.target.value)} className={`${inputClass} font-mono uppercase`} />
          </label>
          <label className="block text-sm font-medium">
            Contact
            <input maxLength={200} value={String(v.contact ?? "")} onChange={(e) => set("contact", e.target.value)} className={inputClass} />
          </label>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {select("entity_type", "Entity type", [
          ["company", "Company"],
          ["llp", "LLP"],
          ["firm", "Partnership firm"],
          ["individual", "Individual / HUF"],
        ])}
        {select("gst_scheme", "GST filing", [
          ["monthly", "Monthly (GSTR-1 / 3B)"],
          ["qrmp", "Quarterly (QRMP)"],
          ["composition", "Composition"],
          ["none", "Not registered"],
        ])}
        {select("itr_type", "Income tax return", [
          ["audit", "Tax audit case"],
          ["business", "Business, no audit"],
          ["non_business", "Non-business (ITR-1/2)"],
          ["tp", "Transfer pricing case"],
          ["none", "Not handled by us"],
        ])}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <fieldset key={g} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <legend className="px-1 font-mono text-[11px] uppercase tracking-wider text-slate-600">{g}</legend>
            <div className="space-y-2.5">
              {CHECKS.filter((c) => c.group === g).map((c) => (
                <label key={c.key} className="flex items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(Number(v[c.key] ?? 0))}
                    onChange={(e) => set(c.key, e.target.checked ? 1 : 0)}
                    className="mt-0.5 size-4 accent-indigo-600"
                  />
                  <span>
                    <span className="block font-semibold">{c.label}</span>
                    <span className="block text-xs text-slate-500">{c.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-5">
        {select("partner_id", "Partner", partners.map((p) => [p.id, p.name]))}
        {select("manager_id", "Manager", managers.map((p) => [p.id, p.name]))}
        {select("staff_id", "Default staff", staff.map((p) => [p.id, p.name]))}
        <label className="block text-sm font-medium">
          Open work (days before due)
          <input type="number" min={1} max={60} value={String(v.lead_days ?? 10)} onChange={(e) => set("lead_days", Number(e.target.value))} className={`${inputClass} font-mono`} />
        </label>
        <label className="block text-sm font-medium">
          AGM date (MM-DD)
          <input placeholder="09-30" maxLength={5} value={String(v.agm_date ?? "")} onChange={(e) => set("agm_date", e.target.value)} className={`${inputClass} font-mono`} />
        </label>
      </div>

      <ErrorLine error={error} />
      <div className="flex justify-end gap-3">
        {onDone && (
          <button type="button" onClick={onDone} className={buttonClass.ghost}>
            Cancel
          </button>
        )}
        <button disabled={busy} className={buttonClass.primary}>
          {busy ? "Saving…" : clientId ? "Save profile and update calendar" : "Create client and calendar"}
        </button>
      </div>
    </form>
  );
}

/** Edit toggle around ProfileForm on the client page. */
export function ProfileEditor(props: Omit<Parameters<typeof ProfileForm>[0], "onDone"> & { summary: ReactNode; canEdit: boolean }) {
  const [editing, setEditing] = useState(!props.initial && props.canEdit);
  if (editing) return <ProfileForm {...props} onDone={props.initial ? () => setEditing(false) : undefined} />;
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1">{props.summary}</div>
      {props.canEdit && (
        <button onClick={() => setEditing(true)} className={buttonClass.ghost}>
          Edit profile
        </button>
      )}
    </div>
  );
}

/** Actions on one compliance item, depending on its status and the user's role. */
export function ItemActions({
  id,
  status,
  isAssignee,
  canManage,
  dueDate,
  people,
}: {
  id: number;
  status: string;
  isAssignee: boolean;
  canManage: boolean;
  dueDate: string;
  people: Person[];
}) {
  const { busy, error, run } = useAction();
  const [mode, setMode] = useState<"" | "return" | "file" | "na" | "reassign" | "redate" | "submit">("");
  const [text, setText] = useState("");
  const [date, setDate] = useState(today());
  const [who, setWho] = useState(String(people[0]?.id ?? ""));
  const act = (action: string, body: object = {}) =>
    run(() => call(`/api/compliance/${id}`, "PATCH", { action, ...body })).then((ok) => {
      if (ok) {
        setMode("");
        setText("");
      }
    });
  const worker = isAssignee || canManage;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {worker && ["pending", "returned"].includes(status) && (
          <button disabled={busy} onClick={() => act("start")} className={buttonClass.ghost}>
            Start work
          </button>
        )}
        {worker && ["pending", "in_progress", "returned"].includes(status) && (
          <button disabled={busy} onClick={() => setMode("submit")} className={buttonClass.dark}>
            Submit for review
          </button>
        )}
        {canManage && status === "submitted" && (
          <>
            <button disabled={busy} onClick={() => setMode("return")} className={buttonClass.red}>
              Return
            </button>
            <button disabled={busy} onClick={() => act("approve")} className={buttonClass.green}>
              ✓ Approve
            </button>
          </>
        )}
        {worker && status === "approved" && (
          <button disabled={busy} onClick={() => setMode("file")} className={buttonClass.green}>
            Record filing
          </button>
        )}
        {canManage && !["filed", "na"].includes(status) && (
          <>
            <button disabled={busy} onClick={() => setMode("reassign")} className={buttonClass.ghost}>
              Reassign
            </button>
            <button disabled={busy} onClick={() => { setDate(dueDate); setMode("redate"); }} className={buttonClass.ghost}>
              Change due date
            </button>
            <button disabled={busy} onClick={() => setMode("na")} className={buttonClass.ghost}>
              Not applicable
            </button>
          </>
        )}
        {canManage && ["filed", "na", "approved"].includes(status) && (
          <button disabled={busy} onClick={() => act("reopen")} className={buttonClass.ghost}>
            Reopen
          </button>
        )}
      </div>

      {mode && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === "submit") act("submit", { note: text });
            if (mode === "return") act("return", { reason: text });
            if (mode === "na") act("na", { reason: text });
            if (mode === "file") act("file", { ack: text, filedOn: date });
            if (mode === "reassign") act("reassign", { assigneeId: who });
            if (mode === "redate") act("redate", { dueDate: date, reason: text });
          }}
        >
          {mode === "reassign" ? (
            <label className="min-w-56 flex-1 text-sm font-medium">
              Assign to
              <select value={who} onChange={(e) => setWho(e.target.value)} className={inputClass}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="min-w-64 flex-1 text-sm font-medium">
              {mode === "submit" && "Note for the reviewer (optional)"}
              {mode === "return" && "What needs to change?"}
              {mode === "na" && "Why doesn't it apply?"}
              {mode === "file" && "Acknowledgement / ARN / SRN number"}
              {mode === "redate" && "Reason (e.g. extension notified)"}
              <input
                autoFocus
                required={mode === "return" || mode === "na" || mode === "file"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={`${inputClass} ${mode === "file" ? "font-mono uppercase" : ""}`}
              />
            </label>
          )}
          {(mode === "file" || mode === "redate") && (
            <label className="text-sm font-medium">
              {mode === "file" ? "Filed on" : "New due date"}
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
            </label>
          )}
          <button type="button" onClick={() => setMode("")} className={buttonClass.ghost}>
            Cancel
          </button>
          <button disabled={busy} className={mode === "return" ? buttonClass.red : buttonClass.primary}>
            Confirm
          </button>
        </form>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

type StageView = {
  id: number;
  seq: number;
  title: string;
  role: string;
  assignee_id: number | null;
  assignee_name: string | null;
  due_date: string;
  done_by_name: string | null;
  done_at: number | null;
};

/** Blueprint stages of one filing, ticked off in order by their owners. */
export function StageList({ stages, userId, canManage, closed }: { stages: StageView[]; userId: number; canManage: boolean; closed: boolean }) {
  const { busy, error, run } = useAction();
  const firstOpen = stages.find((s) => !s.done_at)?.seq;
  const roleLabel: Record<string, string> = { preparer: "Preparer", reviewer: "Reviewer", partner: "Partner" };
  return (
    <div className="space-y-2">
      <ol className="space-y-2">
        {stages.map((s) => {
          const done = Boolean(s.done_at);
          const mine = s.assignee_id === userId || canManage;
          const current = s.seq === firstOpen;
          const late = !done && s.due_date < today();
          return (
            <li
              key={s.id}
              className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-4 py-3 ${
                done ? "border-emerald-200 bg-emerald-50/70" : current ? "border-indigo-300 bg-white shadow-sm" : "border-slate-200 bg-white"
              }`}
            >
              <span
                className={`grid size-8 shrink-0 place-items-center rounded-lg font-mono text-xs font-bold ${
                  done ? "bg-emerald-600 text-white" : current ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {done ? "✓" : String(s.seq).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block font-semibold ${done ? "text-emerald-900" : ""}`}>{s.title}</span>
                <span className="block text-xs text-slate-500">
                  {roleLabel[s.role] ?? s.role} · {s.assignee_name ?? "unassigned"} ·{" "}
                  {done ? (
                    <>done by {s.done_by_name}</>
                  ) : (
                    <span className={late ? "font-bold text-rose-700" : ""}>by {s.due_date.split("-").reverse().join("/")}</span>
                  )}
                </span>
              </span>
              {!closed && mine && (
                <button
                  disabled={busy}
                  onClick={() => run(() => call(`/api/stages/${s.id}`, "PATCH", { done: !done }))}
                  className={`${done ? buttonClass.ghost : buttonClass.green} !px-3 !py-1.5 text-xs`}
                >
                  {done ? "Undo" : "Mark done"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      <ErrorLine error={error} />
    </div>
  );
}

/** Records an event (e.g. a director resigned) and creates the filing it triggers, due N days later. */
export function EventRecorder({ clientId, rules }: { clientId: number; rules: { key: string; title: string; event_label: string; event_days: number }[] }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [ruleKey, setRuleKey] = useState(rules[0]?.key ?? "");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const rule = rules.find((r) => r.key === ruleKey);
  if (!rules.length) return <p className="text-sm text-slate-500">No event-based filings apply to this client&apos;s profile.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        let id = 0;
        run(async () => {
          id = (await call<{ id: number }>(`/api/clients/${clientId}/events`, "POST", { ruleKey, eventDate: date, note })).id;
        }).then((ok) => ok && router.push(`/compliance/${id}`));
      }}
      className="grid gap-3 md:grid-cols-[1.5fr_0.8fr_1.5fr_auto] md:items-end"
    >
      <label className="block text-sm font-medium">
        What happened
        <select value={ruleKey} onChange={(e) => setRuleKey(e.target.value)} className={inputClass}>
          {rules.map((r) => (
            <option key={r.key} value={r.key}>
              {r.event_label} → {r.title.split(" (")[0]}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        On
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
      </label>
      <label className="block text-sm font-medium">
        Details (optional)
        <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Ms A. Shah appointed as additional director" className={inputClass} />
      </label>
      <button disabled={busy} className={buttonClass.primary}>
        {busy ? "Adding…" : `Add filing (due in ${rule?.event_days ?? 0}d)`}
      </button>
      <div className="md:col-span-4">
        <ErrorLine error={error} />
      </div>
    </form>
  );
}
