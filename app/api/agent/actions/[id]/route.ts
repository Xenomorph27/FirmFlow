import { api, badRequest, id, jsonBody } from "@/lib/http";
import { cancelAction, confirmAction } from "@/lib/agent";

type Ctx = { params: Promise<{ id: string }> };

/** { action: "confirm" | "cancel" } for one of the user's own proposals. */
export const POST = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  const actionId = id((await params).id, "proposal");
  if (b.action === "confirm") return confirmAction(user, actionId);
  if (b.action === "cancel") return (cancelAction(user, actionId), { ok: true });
  throw badRequest("Unknown action.");
});
