import { api, id, jsonBody, str } from "@/lib/http";
import { postTicketMessage } from "@/lib/tickets";

type Ctx = { params: Promise<{ id: string }> };

export const POST = api<Ctx>(async (req, user, { params }) => {
  postTicketMessage(user, id((await params).id, "ticket"), str((await jsonBody(req)).body, "Message", { max: 4000 }));
  return { ok: true };
});
