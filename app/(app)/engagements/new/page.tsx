import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { people } from "@/lib/queries";
import { db, plain } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { NewEngagementForm } from "@/components/NewEngagementForm";

export const metadata = { title: "New engagement" };

export default async function NewEngagementPage() {
  const user = await requireUser();
  if (user.role !== "partner" && user.role !== "admin") redirect("/work?type=engagements");
  const clients = plain<{ name: string; gstin: string }>(db().prepare("SELECT name, gstin FROM clients ORDER BY name").all());

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        eyebrow="New engagement"
        title="Open a client engagement"
        sub="Assign a manager and a deadline. The manager then breaks it into tasks for the team."
      />
      <NewEngagementForm
        isAdmin={user.role === "admin"}
        managers={people("manager").map((p) => ({ id: p.id, name: p.name }))}
        partners={people("partner").map((p) => ({ id: p.id, name: p.name }))}
        clients={clients}
      />
    </div>
  );
}
