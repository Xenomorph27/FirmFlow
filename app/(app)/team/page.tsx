import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { people } from "@/lib/queries";
import { ROLE_LABEL } from "@/lib/format";
import { Avatar, Badge, Card, CardTitle, PageHeader } from "@/components/ui";
import { AddUserForm } from "@/components/AddUserForm";

export const metadata = { title: "Team" };

export default async function TeamPage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const team = people();

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Administration" title="Team and access" sub="Who can sign in, and what their role lets them do." />
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardTitle aside={<span className="font-mono text-xs text-slate-500">{team.length} people</span>}>Members</CardTitle>
          <ul className="divide-y divide-slate-100">
            {team.map((p) => (
              <li key={p.id} className={`flex items-center gap-3 px-5 py-3.5 ${p.active ? "" : "opacity-60"}`}>
                <Avatar name={p.name} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{p.name}</span>
                  <span className="block truncate text-sm text-slate-600">
                    {p.email} · {p.title || "No title"}
                    {p.department && ` · ${p.department}`}
                  </span>
                </span>
                {!p.active && <Badge tone="slate">Not active</Badge>}
                <Badge tone={p.role === "admin" ? "red" : p.role === "partner" ? "indigo" : p.role === "manager" ? "amber" : "slate"}>
                  {ROLE_LABEL[p.role]}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-6">
          <AddUserForm />
          <Card>
            <CardTitle>What each role can do</CardTitle>
            <ul className="space-y-3 px-5 py-4 text-sm text-slate-700">
              <li><b>Partner:</b> creates engagements, gives final approval or returns them, drafts invoices.</li>
              <li><b>Manager:</b> splits engagements into tasks, assigns staff, approves or returns work, sends it to the partner.</li>
              <li><b>Staff:</b> sees engagements where they have tasks, updates and submits their own work.</li>
              <li><b>Administrator:</b> sees everything and manages team members.</li>
              <li>Everyone on an engagement can use its conversation and documents.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
