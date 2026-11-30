import { api, id } from "@/lib/http";
import { draftInvoice } from "@/lib/workflow";

type Ctx = { params: Promise<{ id: string }> };

export const POST = api<Ctx>(async (_req, user, { params }) => {
  draftInvoice(user, id((await params).id));
  return { ok: true };
});
