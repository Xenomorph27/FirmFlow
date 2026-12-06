import { api, badRequest, id, jsonBody } from "@/lib/http";
import { actOnForm, deleteForm, type FormAction } from "@/lib/forms";

type Ctx = { params: Promise<{ id: string }> };
const ACTIONS: FormAction[] = ["save", "submit", "approve", "return", "reopen"];

/** { action: save | submit | approve | return | reopen, data?, reason? } */
export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  if (!ACTIONS.includes(b.action as FormAction)) throw badRequest("Unknown action.");
  actOnForm(user, id((await params).id, "form"), b.action as FormAction, { data: b.data, reason: b.reason });
  return { ok: true };
});

export const DELETE = api<Ctx>(async (_req, user, { params }) => {
  deleteForm(user, id((await params).id, "form"));
  return { ok: true };
});
