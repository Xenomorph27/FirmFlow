import { api, id, jsonBody, str } from "@/lib/http";
import { actOnTicket, type TicketAction } from "@/lib/tickets";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  actOnTicket(user, id((await params).id, "ticket"), b.action as TicketAction, {
    result: str(b.result, "Result", { required: false, max: 8000 }),
    minutes: Number(b.minutes ?? 0),
    reason: str(b.reason, "Reason", { required: false, max: 1000 }),
  });
  return { ok: true };
});
