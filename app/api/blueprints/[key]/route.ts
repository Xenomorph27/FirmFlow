import { api, jsonBody } from "@/lib/http";
import { updateBlueprint } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ key: string }> };

/** Edit a workflow blueprint's stages (title, owner role, days from the due date) or switch it on/off. */
export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  updateBlueprint(user, (await params).key, b);
  return { ok: true };
});
