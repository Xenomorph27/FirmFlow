import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { HttpError } from "@/lib/http";
import { canApprove, getForm } from "@/lib/forms";
import { FORM_STATUS, TEMPLATE } from "@/lib/templates";
import { fmtTime } from "@/lib/format";
import { Badge, Eyebrow } from "@/components/ui";
import { FormEditor } from "@/components/forms";

export const metadata = { title: "Form" };

export default async function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  let f;
  try {
    f = getForm(user, Number((await params).id));
  } catch (e) {
    if (e instanceof HttpError) notFound();
    throw e;
  }
  const t = TEMPLATE[f.template];
  const st = FORM_STATUS[f.status];
  const partner = user.role === "admin" || user.role === "partner";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href={f.compliance_id ? `/compliance/${f.compliance_id}` : `/clients/${f.client_id}`} className="text-sm font-semibold text-slate-600 hover:text-slate-900">
          ← {f.compliance_id ? "Back to the filing" : f.client_name}
        </Link>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow>
              <Link href={`/clients/${f.client_id}`} className="hover:underline">
                {f.client_name}
              </Link>{" "}
              · {t.title}
            </Eyebrow>
            <h1 className="mt-2 text-balance text-3xl font-extrabold tracking-tight">{f.title}</h1>
          </div>
          <Badge tone={st.tone}>{st.label}</Badge>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Started by {f.created_by_name}, {fmtTime(f.created_at)}
          {f.submitted_by_name && ` · submitted by ${f.submitted_by_name}`}
          {f.approved_by_name && f.approved_at && ` · signed off by ${f.approved_by_name}, ${fmtTime(f.approved_at)}`}
        </p>
        {f.status === "returned" && f.return_reason && (
          <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <b>Returned: </b>
            {f.return_reason}
          </p>
        )}
      </div>
      <FormEditor
        id={f.id}
        template={f.template}
        status={f.status}
        initial={f.data}
        clientName={f.client_name}
        period={f.period || f.item_period || ""}
        canApprove={canApprove(user, f.template)}
        canReopen={partner}
        signer={user.name}
        canDelete={f.status !== "approved" && (f.created_by === user.id || partner)}
      />
    </div>
  );
}
