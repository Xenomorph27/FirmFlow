import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { canEditProfiles, listClients } from "@/lib/compliance/service";
import { ENTITY_LABEL, GST_LABEL } from "@/lib/format";
import { Badge, Card, Empty, PageHeader, buttonClass } from "@/components/ui";

export const metadata = { title: "Clients" };

export default async function ClientsPage() {
  const user = await requireUser();
  const clients = listClients(user);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Clients"
        title="Clients and their compliance"
        sub="Each client's profile decides which filings FirmFlow schedules for them. Set it up once; the calendar keeps itself up to date."
        action={
          canEditProfiles(user) ? (
            <Link href="/clients/new" className={buttonClass.primary}>
              + Add client
            </Link>
          ) : undefined
        }
      />
      <Card>
        {clients.length === 0 ? (
          <Empty>No clients yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead className="bg-slate-50 text-xs">
                <tr>
                  {["Client", "Type", "GST", "Manager", "Staff", "Open now", "Overdue", "Tickets"].map((h) => (
                    <th key={h} scope="col" className="px-5 py-3.5 font-mono font-medium uppercase tracking-wider text-slate-500">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                    <th scope="row" className="px-5 py-3.5">
                      <Link href={`/clients/${c.id}`} className="font-bold hover:text-indigo-700">
                        {c.name}
                      </Link>
                      {c.gstin && <span className="block font-mono text-[11px] font-normal text-slate-500">{c.gstin}</span>}
                    </th>
                    {c.has_profile ? (
                      <>
                        <td className="px-5 py-3.5 text-sm">{ENTITY_LABEL[c.entity_type ?? ""] ?? "-"}</td>
                        <td className="px-5 py-3.5 text-sm">{GST_LABEL[c.gst_scheme ?? ""] ?? "-"}</td>
                        <td className="px-5 py-3.5 text-sm">{c.manager_name ?? "-"}</td>
                        <td className="px-5 py-3.5 text-sm">{c.staff_name ?? "-"}</td>
                        <td className="px-5 py-3.5 font-mono text-sm">{c.open_items}</td>
                        <td className="px-5 py-3.5">{c.overdue_items ? <Badge tone="red">{c.overdue_items}</Badge> : <span className="font-mono text-sm text-slate-400">0</span>}</td>
                        <td className="px-5 py-3.5 font-mono text-sm">{c.open_tickets}</td>
                      </>
                    ) : (
                      <td colSpan={7} className="px-5 py-3.5 text-sm">
                        <Link href={`/clients/${c.id}`} className="font-semibold text-indigo-700 hover:underline">
                          Set up compliance profile →
                        </Link>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
