import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listEngagements } from "@/lib/access";
import { listDocuments } from "@/lib/documents";
import { kickIndexer } from "@/lib/docs/indexer";
import { aiStatus, warmLocalModel } from "@/lib/ai/provider";
import { agentFacts, agentHistory } from "@/lib/agent";
import { geminiConfigured, geminiModel } from "@/lib/ai/gemini";
import { PageHeader } from "@/components/ui";
import { Agent } from "@/components/Agent";
import { Assistant } from "@/components/Assistant";

export const metadata = { title: "AI Assistant" };

type Mode = "firm" | "documents";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ mode?: string; doc?: string }> }) {
  const user = await requireUser();
  const { mode: m, doc } = await searchParams;
  const mode: Mode = m === "documents" || doc ? "documents" : "firm";
  const configured = geminiConfigured();

  const modes: { key: Mode; label: string; title: string; points: string[] }[] = [
    {
      key: "firm",
      label: "Clients, filings and the books",
      title: "Read-only lookups, writes only on your OK",
      points: [
        `Reads the compliance calendar, filing rules and the firm's database (${agentFacts().entities} entities) with your permissions.`,
        "Can propose a ticket, form or event filing; nothing changes until you press Confirm.",
        "Uses Google Gemini. DSC and portal details are never sent; a PDF you attach here for testing is.",
      ],
    },
    {
      key: "documents",
      label: "Ask a document",
      title: "Answers with the pages they came from",
      points: [
        "Upload a statement, invoice, ledger or certificate and ask in plain language.",
        "Totals are added up by code from figures read off each page, not by the model.",
        "On the local model, documents never leave the firm's PC. Gemini is there too, for testing with a PDF.",
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="AI Assistant"
        title="Ask FirmFlow"
        sub="One assistant, two kinds of question. Pick what you're asking about; the chat is also one click away on every screen (Ask AI, bottom right)."
      />
      <div className="grid gap-3 md:grid-cols-2" role="tablist" aria-label="What are you asking about?">
        {modes.map((x) => {
          const on = x.key === mode;
          return (
            <Link
              key={x.key}
              href={`/assistant?mode=${x.key}`}
              role="tab"
              aria-selected={on}
              className={`rounded-2xl border p-4 transition ${on ? "border-slate-900 bg-white shadow-md ring-1 ring-slate-900" : "border-slate-200 bg-white/70 hover:border-slate-400"}`}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="font-bold">{x.label}</span>
                <span className={`size-3 rounded-full border-2 ${on ? "border-slate-900 bg-slate-900" : "border-slate-300"}`} aria-hidden />
              </span>
              <span className="mt-1 block text-sm font-semibold text-indigo-700">{x.title}</span>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                {x.points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span className="text-emerald-600" aria-hidden>
                      ✓
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
            </Link>
          );
        })}
      </div>

      {mode === "firm" ? (
        <>
          {!configured && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 text-sm text-amber-950">
              <p className="font-bold">Set up Gemini to use this part of the assistant</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Create an API key in Google AI Studio.</li>
                <li>
                  Put it after <code className="rounded bg-white px-1.5 py-0.5">GEMINI_API_KEY=</code> in{" "}
                  <code className="rounded bg-white px-1.5 py-0.5">FirmFlow\.env.local</code> (or in Vercel&apos;s environment variables for the hosted copy).
                </li>
                <li>Restart FirmFlow (or redeploy).</li>
              </ol>
            </div>
          )}
          <Agent initial={agentHistory(user)} configured={configured} model={geminiModel()} />
          <p className="text-xs text-slate-500">
            What you type here, earlier answers in this conversation, and the data its tools look up (client names, filings, figures from the
            firm&apos;s database) are sent to Google&apos;s Gemini API, and so is the text of a PDF you attach here for testing. Documents
            uploaded to FirmFlow&apos;s files, DSC and portal details are never sent.
          </p>
        </>
      ) : (
        <DocumentsMode userDoc={doc} user={user} />
      )}
    </div>
  );
}

async function DocumentsMode({ user, userDoc }: { user: Awaited<ReturnType<typeof requireUser>>; userDoc?: string }) {
  kickIndexer();
  warmLocalModel();
  const docs = listDocuments(user);
  const engagements = listEngagements(user)
    .filter((e) => e.status !== "approved")
    .map((e) => ({ id: e.id, title: e.title, client: e.client_name }));
  return (
    <Assistant initialDocs={docs} engagements={engagements} initialDocId={userDoc ? Number(userDoc) : (docs[0]?.id ?? null)} status={await aiStatus()}
      gemini={{ configured: geminiConfigured(), model: geminiModel() }}
    />
  );
}
