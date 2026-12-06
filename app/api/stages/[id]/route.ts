import { api, id, jsonBody } from "@/lib/http";
import { toggleStage } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ id: string }> };

/** Tick a workflow stage done, or undo it. */
export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  toggleStage(user, id((await params).id, "stage"), Boolean(b.done));
  return { ok: true };
});
