import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canEditRules, listOverrides, listRules } from "@/lib/compliance/service";
import { AREAS, describeDue, parseApplies } from "@/lib/compliance/rules";
import { ENTITY_LABEL, FREQUENCY_LABEL, GST_LABEL, fmtDate, fmtTime } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, PageHeader, buttonClass } from "@/components/ui";
import { ExtensionForm, RemoveOverride, RuleEditor } from "@/components/rules";

export const metadata = { title: "Filing rules" };

const FIELD_LABEL: Record<string, string> = {
  entity_type: "Entity",
  gst_scheme: "GST",
  itr_type: "ITR",
  gst_annual: "GSTR-9 applies",
  gst_9c: "GSTR-9C applies",
  gst_lut: "Exporter (LUT)",
  gst_iff: "Uses IFF",
  tds: "TDS / TCS",
  advance_tax: "Advance tax",
  sft: "SFT reporting",
  roc_deposits: "Has deposits (DPT-3)",
  roc_msme: "MSME dues",
  payroll: "Payroll",
  accounting: "Books retainer",
  statutory_audit: "Statutory audit",
  fema: "Foreign investment",
};
const VALUE_LABEL: Record<string, string> = {
  ...ENTITY_LABEL,
  ...GST_LABEL,
  non_business: "non-business",
  business: "business, no audit",
  audit: "tax audit",
  tp: "transfer pricing",
};

/** "gst_scheme=monthly|qrmp & gst_annual" → ["GST: Monthly or Quarterly (QRMP)", "GSTR-9 applies"] */
function conditionChips(applies: string): string[] {
  try {
    const parts = parseApplies(applies);
    if (!parts.length) return ["Every client"];
    return parts.map(({ field, op, values }) => {
      const name = FIELD_LABEL[field] ?? field;
      if (op === "flag") return name;
      const vals = values.map((v) => VALUE_LABEL[v] ?? v).join(" or ");
      return op === "=" ? `${name}: ${vals}` : `${name}: not ${vals}`;
    });
  } catch {
    return [applies];
  }
}

export default async function RulesPage() {
  const user = await requireUser();
  const rules = listRules();
  const overrides = listOverrides();
  const canEdit = canEditRules(user);

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Standard automation · due-date rules"
        title="Filing rules and extensions"
        sub={
          <>
            Every recurring filing comes from these rules, not from fixed dates. When CBDT, CBIC or MCA extends a date, record
            the extension below and every client&apos;s open filing moves with it. Dates someone changed by hand on a filing are
            left alone.
          </>
        }
        action={
          <Link href="/work?type=filings" className={buttonClass.ghost}>
            ← Recurring filings
          </Link>
        }
      />

      <Card spotlight className="overflow-hidden">
        <CardTitle aside={<Badge tone="amber">{overrides.length} active</Badge>}>Notified extensions</CardTitle>
        <div className="grid gap-8 p-5 lg:grid-cols-[1.2fr_1fr]">
          {canEdit ? (
            <ExtensionForm rules={rules.filter((r) => r.frequency !== "event" && r.enabled).map((r) => ({ key: r.key, title: r.title }))} />
          ) : (
            <p className="text-sm text-slate-600">Partners and admins record extensions here.</p>
          )}
          <div>
            {overrides.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
                No extensions recorded. Filings follow the rules below.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {overrides.map((o) => (
                  <li key={o.id} className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
                    <div className="min-w-0 text-sm">
                      <p className="font-bold">
                        {o.rule_title} · {o.period}
                      </p>
                      <p className="text-amber-900">
                        Now due <b>{fmtDate(o.due_date)}</b> · {o.reason}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {o.by}, {fmtTime(o.created_at)}
                      </p>
                    </div>
                    {canEdit && <RemoveOverride id={o.id} />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      {AREAS.map((area) => {
        const list = rules.filter((r) => r.area === area);
        if (!list.length) return null;
        return (
          <Card key={area} className="overflow-hidden">
            <CardTitle aside={<span className="font-mono text-xs text-slate-500">{list.length} rules</span>}>{area}</CardTitle>
            {list.length === 0 ? (
              <Empty>No rules.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {list.map((r) => (
                  <li key={r.key} className={`grid gap-3 px-5 py-4 lg:grid-cols-[1.5fr_1.6fr_1fr_auto] lg:items-start ${r.enabled ? "" : "opacity-55"}`}>
                    <div className="min-w-0">
                      <p className="font-bold">
                        {r.title}
                        {!r.enabled && <span className="ml-2 align-middle text-xs font-semibold text-rose-700">off</span>}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] uppercase tracking-wider text-slate-500">
                        {r.code} · {FREQUENCY_LABEL[r.frequency]}
                      </p>
                    </div>
                    <div className="text-sm">
                      <p className="font-semibold text-slate-900">{describeDue(r)}</p>
                      {r.notes && <p className="mt-0.5 text-slate-500">{r.notes}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {conditionChips(r.applies).map((c) => (
                        <span key={c} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          {c}
                        </span>
                      ))}
                      <span className="w-full text-xs text-slate-500">
                        {r.frequency === "event" ? "Added when an event is recorded" : `${r.open_items} open · ${r.clients} clients`}
                      </span>
                    </div>
                    {canEdit && <RuleEditor rule={r} />}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}
