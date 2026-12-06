import { requireUser } from "@/lib/auth";
import { agentFacts, agentHistory } from "@/lib/agent";
import { geminiConfigured, geminiModel } from "@/lib/ai/gemini";
import { PageHeader } from "@/components/ui";
import { Agent } from "@/components/Agent";

export const metadata = { title: "Agent" };

export default async function AgentPage() {
  const user = await requireUser();
  const configured = geminiConfigured();
  const facts = agentFacts();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Standard automation · AI agent"
        title="Ask the agent"
        sub={
          <>
            It reads the compliance calendar, filing rules and the firm&apos;s database ({facts.entities} fictional entities: books,
            registrations, GST and TDS figures) with your permissions. It can propose a ticket, a form or an event filing, and
            nothing changes until you confirm. Everything it does can also be done by hand.
          </>
        }
      />
      {!configured && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 text-sm text-amber-950">
          <p className="font-bold">Set up Gemini to use the agent</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Create an API key in Google AI Studio.</li>
            <li>
              Open <code className="rounded bg-white px-1.5 py-0.5">FirmFlow\.env.local</code> and put the key after{" "}
              <code className="rounded bg-white px-1.5 py-0.5">GEMINI_API_KEY=</code>
            </li>
            <li>Restart FirmFlow.</li>
          </ol>
        </div>
      )}
      <Agent initial={agentHistory(user)} configured={configured} model={geminiModel()} />
      <p className="text-xs text-slate-500">
        What you type here, the agent&apos;s earlier answers in this conversation, and the data its tools look up (client names,
        filings, figures from the firm&apos;s database) are sent to Google&apos;s Gemini API. Uploaded documents, DSC and portal details
        are never sent. The demo data is fictional.
      </p>
    </div>
  );
}
