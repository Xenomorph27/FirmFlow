import { api, id } from "@/lib/http";
import { deleteDocument, getDocument } from "@/lib/documents";

type Ctx = { params: Promise<{ id: string }> };

export const GET = api<Ctx>(async (_req, user, { params }) => ({ document: getDocument(user, id((await params).id)) }));

export const DELETE = api<Ctx>(async (_req, user, { params }) => {
  deleteDocument(user, id((await params).id));
  return { ok: true };
});
