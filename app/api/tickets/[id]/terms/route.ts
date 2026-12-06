import { api, id, jsonBody } from "@/lib/http";
import { updateTerms } from "@/lib/tickets";

type Ctx = { params: Promise<{ id: string }> };

/** Change a ticket's billing terms (client charge, worker payout) before it is resolved. */
export const PATCH = api<Ctx>(async (req, user, { params }) => {
  updateTerms(user, id((await params).id, "ticket"), await jsonBody(req));
  return { ok: true };
});
