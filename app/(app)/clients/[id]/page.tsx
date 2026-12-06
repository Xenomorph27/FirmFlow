import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { canEditProfiles, eventRulesFor, getClient, listItems, type ItemView } from "@/lib/compliance/service";
import { canRaise, listTickets, ticketNo } from "@/lib/tickets";
import { people } from "@/lib/queries";
import { ENTITY_LABEL, GST_LABEL, ITEM_STATUS, PRIORITY, TICKET_STATUS, daysUntil, fmtDate, fmtTime } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, Eyebrow, Tabs, buttonClass } from "@/components/ui";
import { EventRecorder, ProfileEditor } from "@/components/compliance";
import { NewForm } from "@/components/forms";
import { listForms } from "@/lib/forms";
import { FORM_STATUS, TEMPLATES } from "@/lib/templates";

const ITR: Record<string, string> = {
  none: "Not handled",
  non_business: "ITR-1 / ITR-2",
  business: "Business, no audit",
  audit: "Tax audit case",
  tp: "Transfer pricing case",
};
const FLAGS: [string, string][] = [
  ["gst_annual", "GSTR-9"],
  ["gst_9c", "GSTR-9C"],
  ["gst_lut", "LUT"],
  ["tds", "TDS / TCS"],
  ["advance_tax", "Advance tax"],
  ["statutory_audit", "Statutory audit"],
  ["accounting", "Books and MIS"],
  ["roc_deposits", "DPT-3"],
  ["roc_msme", "MSME-1"],
  ["payroll", "PF and ESI"],
  ["gst_iff", "IFF"],
  ["sft", "SFT"],
  ["fema", "FLA / FEMA"],
];

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await requireUser();
  const clientId = Number((await params).id);
  let data;
  try {
    data = getClient(user, clientId);
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const { client, profile } = data;
  const sp = await searchParams;
  const view = (["due", "overdue", "all", "filed"].includes(sp.view ?? "") ? sp.view : "all") as ItemView;
  const items = profile ? listItems(user, { view, clientId }) : [];
  const tickets = listTickets(user, { view: "all", clientId });
  const forms = listForms(user, { clientId }).filter((f) => f.template !== "filing_review");
  const pick = (role: string) => people(role).map((p) => ({ id: p.id, name: p.name }));
  const t = new Date().toISOString().slice(0, 10);
  const shown = view === "all" ? items.filter((i) => i.due_date >= t || !["filed", "na"].includes(i.status)).slice(0, 80) : items;

  const summary = profile ? (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Entity", ENTITY_LABEL[profile.entity_type]],
          ["GST", GST_LABEL[profile.gst_scheme]],
          ["Income tax", ITR[profile.itr_type]],
          ["Work opens", `${profile.lead_days} days before due`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{k}</dt>
            <dd className="mt-1 font-bold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-1.5">
        {FLAGS.filter(([k]) => (profile as unknown as Record<string, number>)[k]).map(([, label]) => (
          <span key={label} className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
            ✓ {label}
          </span>
        ))}
        {profile.entity_type === "company" && (
          <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
            ✓ Board meetings, AGM, AOC-4, MGT-7, director KYC
          </span>
        )}
        {profile.entity_type === "llp" && (
          <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">✓ LLP Form 11 and Form 8</span>
        )}
      </div>
      <p className="text-sm text-slate-600">
        Manager <b>{client.manager_name ?? "-"}</b> · default staff <b>{client.staff_name ?? "-"}</b>
      </p>
    </div>
  ) : (
    <p className="text-slate-600">No compliance profile yet.</p>
  );

  return (
    <div className="space-y-8">
      <div>
        <Link href="/clients" className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← All clients
        </Link>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>{client.gstin ? `GSTIN ${client.gstin}` : "Client"}</Eyebrow>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">{client.name}</h1>
          </div>
          {canRaise(user) && (
            <Link href={`/tickets/new?client=${client.id}`} className={buttonClass.primary}>
              + Raise a ticket
            </Link>
          )}
        </div>
      </div>

      <Card className="p-6">
        <h2 className="mb-4 font-bold">Compliance profile</h2>
        <ProfileEditor
          clientId={client.id}
          initial={profile as unknown as Record<string, string | number | null> | null}
          partners={pick("partner")}
          managers={pick("manager")}
          staff={[...pick("staff"), ...pick("manager")]}
          canEdit={canEditProfiles(user)}
          summary={summary}
        />
      </Card>

      <Card className="overflow-hidden">
        <CardTitle aside={<Link href="/templates" className="text-sm font-semibold text-indigo-700 hover:underline">All templates</Link>}>Forms</CardTitle>
        <div className="border-b border-slate-100 p-5">
          <NewForm
            clientId={client.id}
            label="Start form"
            templates={TEMPLATES.filter((x) => x.attach === "client").map((x) => ({ key: x.key, title: x.title, hasPeriod: x.hasPeriod }))}
          />
        </div>
        {forms.length === 0 ? (
          <Empty>No onboarding, engagement letter or checklist yet.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {forms.map((f) => (
              <li key={f.id}>
                <Link href={`/forms/${f.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                  <span className="min-w-0">
                    <span className="block font-semibold">{f.title}</span>
                    <span className="text-xs text-slate-500">Updated {fmtTime(f.updated_at)}</span>
                  </span>
                  <Badge tone={FORM_STATUS[f.status].tone}>{FORM_STATUS[f.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {profile && canEditProfiles(user) && (
        <Card className="p-6">
          <h2 className="font-bold">Record an event</h2>
          <p className="mb-4 mt-1 text-sm text-slate-600">
            Event-based filings (DIR-12, PAS-3, CHG-1, MGT-14, FC-GPR…) are added when something happens. The due date is set from the
            event date using the filing rules.
          </p>
          <EventRecorder
            clientId={client.id}
            rules={eventRulesFor(client.id).map((r) => ({ key: r.key, title: r.title, event_label: r.event_label, event_days: r.event_days }))}
          />
        </Card>
      )}

      {profile && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-2xl font-extrabold tracking-tight">Compliance calendar</h2>
            <Tabs
              active={view}
              tabs={[
                { key: "all", label: "Upcoming and open", href: `/clients/${client.id}?view=all` },
                { key: "due", label: "Open now", href: `/clients/${client.id}?view=due` },
                { key: "overdue", label: "Overdue", href: `/clients/${client.id}?view=overdue` },
                { key: "filed", label: "Filed", href: `/clients/${client.id}?view=filed` },
              ]}
            />
          </div>
          <Card>
            {shown.length === 0 ? (
              <Empty>Nothing here.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {shown.map((it) => {
                  const d = daysUntil(it.due_date);
                  const done = it.status === "filed" || it.status === "na";
                  const s = ITEM_STATUS[it.status];
                  return (
                    <li key={it.id}>
                      <Link href={`/compliance/${it.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-slate-50">
                        <span className={`w-28 shrink-0 font-mono text-sm ${!done && d < 0 ? "font-bold text-rose-700" : "text-slate-700"}`}>{fmtDate(it.due_date)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold">{it.title}</span> <span className="text-sm text-slate-500">· {it.period}</span>
                        </span>
                        <span className="text-sm text-slate-600">{it.assignee_name}</span>
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          {view === "all" && <p className="text-sm text-slate-500">Showing open items and everything due from today, up to 80. Use the compliance calendar for the full list.</p>}
        </div>
      )}

      <Card>
        <CardTitle>Tickets (special work)</CardTitle>
        {tickets.length === 0 ? (
          <Empty>No tickets for this client.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {tickets.map((k) => (
              <li key={k.id}>
                <Link href={`/tickets/${k.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-slate-50">
                  <span className="font-mono text-xs text-slate-500">{ticketNo(k.id)}</span>
                  <span className="min-w-0 flex-1 font-semibold">{k.title}</span>
                  <Badge tone={PRIORITY[k.priority].tone}>{PRIORITY[k.priority].label}</Badge>
                  <Badge tone={TICKET_STATUS[k.status].tone}>{TICKET_STATUS[k.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
