import { api, id, jsonBody, str } from "@/lib/http";
import { actOnItem, type ItemAction } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  actOnItem(user, id((await params).id, "item"), b.action as ItemAction, {
    reason: str(b.reason, "Reason", { required: false, max: 1000 }),
    note: str(b.note, "Note", { required: false, max: 2000 }),
    ack: str(b.ack, "Acknowledgement", { required: false, max: 60 }),
    filedOn: str(b.filedOn, "Filed on", { required: false, max: 10 }),
    dueDate: str(b.dueDate, "Due date", { required: false, max: 10 }),
    assigneeId: b.assigneeId ? Number(b.assigneeId) : undefined,
  });
  return { ok: true };
});
