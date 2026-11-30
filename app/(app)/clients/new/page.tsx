import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canEditProfiles } from "@/lib/compliance/service";
import { people } from "@/lib/queries";
import { Card, PageHeader } from "@/components/ui";
import { ProfileForm } from "@/components/compliance";

export const metadata = { title: "Add client" };

export default async function NewClientPage() {
  const user = await requireUser();
  if (!canEditProfiles(user)) redirect("/clients");
  const pick = (role: string) => people(role).map((p) => ({ id: p.id, name: p.name }));
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Add client"
        title="New client and compliance profile"
        sub="Tick what applies. FirmFlow then lists every recurring filing for this client with its due date and assigns it to the team."
      />
      <Card className="p-6 sm:p-8">
        <ProfileForm clientId={null} initial={null} partners={pick("partner")} managers={pick("manager")} staff={[...pick("staff"), ...pick("manager")]} />
      </Card>
    </div>
  );
}
