import { api, jsonBody, str, id } from "@/lib/http";
import { addTask } from "@/lib/workflow";

type Ctx = { params: Promise<{ id: string }> };

export const POST = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  addTask(user, id((await params).id), {
    title: str(b.title, "Task", { max: 200 }),
    assigneeId: id(b.assigneeId, "assignee"),
    dueDate: str(b.dueDate, "Due date", { max: 10 }),
    instructions: str(b.instructions, "Instructions", { required: false }),
  });
  return { ok: true };
});
