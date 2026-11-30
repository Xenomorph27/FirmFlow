import { requireUser } from "@/lib/auth";
import { listEngagements } from "@/lib/access";
import { listDocuments } from "@/lib/documents";
import { kickIndexer } from "@/lib/docs/indexer";
import { aiStatus } from "@/lib/ai/provider";
import { PageHeader } from "@/components/ui";
import { Assistant } from "@/components/Assistant";

export const metadata = { title: "Document assistant" };

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  const user = await requireUser();
  kickIndexer();
  const { doc } = await searchParams;
  const docs = listDocuments(user);
  const engagements = listEngagements(user)
    .filter((e) => e.status !== "approved")
    .map((e) => ({ id: e.id, title: e.title, client: e.client_name }));

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Document assistant"
        title="Ask your documents"
        sub="Upload a statement, invoice, ledger or certificate, then ask in plain language. Totals are calculated by code from the figures read off each page, and every answer shows which pages it used."
      />
      <Assistant
        initialDocs={docs}
        engagements={engagements}
        initialDocId={doc ? Number(doc) : (docs[0]?.id ?? null)}
        status={await aiStatus()}
      />
    </div>
  );
}
