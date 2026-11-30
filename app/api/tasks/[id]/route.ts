import { api, jsonBody, str, id } from "@/lib/http";
import { actOnTask, type TaskAction } from "@/lib/workflow";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  actOnTask(user, id((await params).id), b.action as TaskAction, str(b.reason, "Reason", { required: false, max: 1000 }));
  return { ok: true };
});
