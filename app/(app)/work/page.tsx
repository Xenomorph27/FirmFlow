import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canRaise } from "@/lib/tickets";
import { PageHeader, Tabs, buttonClass } from "@/components/ui";
import { AllWork, EngagementsWork, FilingsWork, TicketsWork, WORK_TYPES, workCounts, type WorkParams, type WorkType } from "@/components/work";

export const metadata = { title: "Work" };

const SUB: Record<WorkType, string> = {
  all: "Everything open for your clients in one list, soonest due first: recurring filings, engagements and one-off tickets.",
  filings:
    "Standard automation: every recurring GST, TDS/TCS, income tax, ROC, PF/ESI and FEMA filing, generated from editable due-date rules and each client's profile.",
  engagements: "Multi-step client jobs with tasks, reviews and partner approval, ending in an invoice.",
  tickets: "Special automation: one-off work a manager hands out. The assignee reports back, and resolving it drafts the client invoice and the worker's payout.",
};

export default async function WorkPage({ searchParams }: { searchParams: Promise<WorkParams> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const type = (WORK_TYPES.some((t) => t.key === sp.type) ? sp.type : "all") as WorkType;
  const counts = workCounts(user);
  const partner = user.role === "partner" || user.role === "admin";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Client work"
        title="Work"
        sub={SUB[type]}
        action={
          <div className="flex flex-wrap gap-2">
            {(type === "all" || type === "tickets") && canRaise(user) && (
              <Link href="/tickets/new" className={buttonClass.primary}>
                + Raise ticket
              </Link>
            )}
            {(type === "all" || type === "engagements") && partner && (
              <Link href="/engagements/new" className={type === "engagements" ? buttonClass.primary : buttonClass.ghost}>
                + New engagement
              </Link>
            )}
            {type === "filings" && user.role !== "staff" && (
              <Link href="/rules" className={buttonClass.dark}>
                Rules and extensions
              </Link>
            )}
          </div>
        }
      />
      <nav aria-label="Work type" className="flex flex-wrap gap-2">
        {WORK_TYPES.map((t) => (
          <Link
            key={t.key}
            href={t.key === "all" ? "/work" : `/work?type=${t.key}`}
            aria-current={t.key === type ? "page" : undefined}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
              t.key === type ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
            }`}
          >
            {t.label}
            <span className={`rounded-full px-1.5 font-mono text-[11px] ${t.key === type ? "bg-white/20" : "bg-slate-100 text-slate-600"}`}>{counts[t.key]}</span>
          </Link>
        ))}
      </nav>
      {type === "all" && <AllWork user={user} q={sp.q?.trim() || undefined} />}
      {type === "filings" && <FilingsWork user={user} sp={sp} />}
      {type === "engagements" && <EngagementsWork user={user} sp={sp} />}
      {type === "tickets" && <TicketsWork user={user} sp={sp} />}
    </div>
  );
}
