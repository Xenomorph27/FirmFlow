import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canRaise } from "@/lib/tickets";
import { db, plain } from "@/lib/db";
import { people } from "@/lib/queries";
import { PageHeader } from "@/components/ui";
import { NewTicketForm } from "@/components/tickets";

export const metadata = { title: "Raise ticket" };

export default async function NewTicketPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const user = await requireUser();
  if (!canRaise(user)) redirect("/work?type=tickets");
  const clients = plain<{ id: number; name: string }>(db().prepare("SELECT id, name FROM clients ORDER BY name").all());
  const assignees = [...people("staff"), ...people("manager")].map((p) => ({ id: p.id, name: p.name, pay_rate: p.pay_rate }));
  const c = Number((await searchParams).client);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Special automation" title="Raise a ticket" sub="Assign one-off work for a client to a team member. They report the result here; you resolve or reopen it." />
      <NewTicketForm clients={clients} people={assignees} defaultClient={Number.isInteger(c) && c > 0 ? c : undefined} />
    </div>
  );
}
