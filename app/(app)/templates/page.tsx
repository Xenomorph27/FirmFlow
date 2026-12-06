import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canEditRules, listClients, loadBlueprints } from "@/lib/compliance/service";
import { formCounts, listForms } from "@/lib/forms";
import { FORM_STATUS, TEMPLATES } from "@/lib/templates";
import { STAGE_ROLE_LABEL } from "@/lib/blueprints";
import { fmtTime } from "@/lib/format";
import { Badge, Card, CardTitle, Empty, PageHeader, Tabs } from "@/components/ui";
import { BlueprintEditor, NewForm } from "@/components/forms";

export const metadata = { title: "Templates" };

const offsetLabel = (n: number) => (n === 0 ? "on the due date" : n < 0 ? `${-n}d before` : `${n}d after`);

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ t?: string; s?: string }> }) {
  const user = await requireUser();
  const { t = "", s = "" } = await searchParams;
  const counts = formCounts(user);
  const forms = listForms(user, { template: t || undefined, status: s || undefined });
  const clients = listClients(user).map((c) => ({ id: c.id, name: c.name }));
  const blueprints = loadBlueprints();
  const canEdit = canEditRules(user);
  const startable = TEMPLATES.filter((x) => x.attach === "client").map((x) => ({ key: x.key, title: x.title, hasPeriod: x.hasPeriod }));
  const waiting = Object.values(counts).reduce((n, c) => n + c.waiting, 0);
  const q = (o: { t?: string; s?: string }) => `/templates?${new URLSearchParams({ ...(t ? { t } : {}), ...(s ? { s } : {}), ...o }).toString()}`;

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Standard automation · templates"
        title="Templates and forms"
        sub="Onboarding, engagement letters, document checklists and filing reviews, each with its own form and sign-off. Forms start filled in from what FirmFlow already knows about the client."
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {TEMPLATES.map((x) => {
          const c = counts[x.key] ?? { total: 0, waiting: 0 };
          return (
            <Link
              key={x.key}
              href={q({ t: x.key, s: "" })}
              className={`group rounded-2xl border bg-white/90 p-5 shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:shadow-md ${t === x.key ? "border-indigo-400 ring-2 ring-indigo-500/20" : "border-slate-200"}`}
            >
              <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{x.attach === "compliance" ? "From a filing" : "Per client"}</p>
              <h2 className="mt-1.5 font-bold leading-snug">{x.title}</h2>
              <p className="mt-1.5 text-sm text-slate-600">{x.description}</p>
              <p className="mt-3 text-xs font-semibold text-slate-700">
                {c.total} {c.total === 1 ? "form" : "forms"}{c.waiting ? <span className="ml-2 text-amber-700">· {c.waiting} awaiting sign-off</span> : null}
              </p>
            </Link>
          );
        })}
      </section>

      <Card spotlight className="overflow-hidden">
        <CardTitle>Start a form</CardTitle>
        <div className="p-5">
          <NewForm templates={startable} clients={clients} label="Start form" />
          <p className="mt-3 text-sm text-slate-500">The filing review checklist is opened from a filing&apos;s page, so it&apos;s tied to that return.</p>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardTitle aside={waiting ? <Badge tone="amber">{waiting} awaiting sign-off</Badge> : undefined}>
          {t ? TEMPLATES.find((x) => x.key === t)?.title : "All forms"}
        </CardTitle>
        <div className="border-b border-slate-100 px-5 py-3">
          <Tabs
            active={s || "all"}
            tabs={[
              { key: "all", label: "All", href: q({ s: "" }) },
              { key: "draft", label: "Drafts", href: q({ s: "draft" }) },
              { key: "submitted", label: "Awaiting sign-off", href: q({ s: "submitted" }) },
              { key: "returned", label: "Returned", href: q({ s: "returned" }) },
              { key: "approved", label: "Signed off", href: q({ s: "approved" }) },
            ]}
          />
          {t && (
            <Link href={`/templates${s ? `?s=${s}` : ""}`} className="mt-2 inline-block text-sm font-semibold text-indigo-700 hover:underline">
              Show every template
            </Link>
          )}
        </div>
        {forms.length === 0 ? (
          <Empty>No forms here yet.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {forms.map((f) => {
              const st = FORM_STATUS[f.status];
              return (
                <li key={f.id}>
                  <Link href={`/forms/${f.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50">
                    <div className="min-w-0">
                      <p className="font-semibold">{f.title}</p>
                      <p className="text-xs text-slate-500">
                        {f.client_name} · started by {f.created_by_name} · updated {fmtTime(f.updated_at)}
                      </p>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <section className="space-y-4">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight">Recurring compliance workflow blueprints</h2>
          <p className="mt-1 max-w-2xl text-slate-600">
            The stages every filing goes through, who does each, and how many days before the due date. Stages appear on a filing
            when it comes within 45 days. Preparer = the filing&apos;s assignee; reviewer = the client&apos;s manager; partner = the client&apos;s partner.
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {blueprints.map((b) => (
            <Card key={b.key} className={`p-5 ${b.enabled ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold">
                    {b.title}
                    {!b.enabled && <span className="ml-2 text-xs font-semibold text-rose-700">off</span>}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] uppercase tracking-wider text-slate-500">{b.codes.split(",").join(" · ")}</p>
                </div>
              </div>
              <ol className="mt-3 space-y-1.5">
                {b.stages.map((st, i) => (
                  <li key={i} className="grid grid-cols-[1.25rem_1fr_auto] items-baseline gap-2 text-sm">
                    <span className="font-mono text-xs text-slate-400">{i + 1}</span>
                    <span>
                      {st.title} <span className="text-slate-500">· {STAGE_ROLE_LABEL[st.role]}</span>
                    </span>
                    <span className="font-mono text-xs text-slate-600">{offsetLabel(st.offset)}</span>
                  </li>
                ))}
              </ol>
              {canEdit && (
                <div className="mt-4">
                  <BlueprintEditor bpKey={b.key} enabled={!!b.enabled} stages={b.stages} />
                </div>
              )}
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
