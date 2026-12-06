import { api, id, jsonBody, str } from "@/lib/http";
import { createTicket } from "@/lib/tickets";

export const POST = api(async (req, user) => {
  const b = await jsonBody(req);
  return {
    id: createTicket(user, {
      clientId: id(b.clientId, "client"),
      title: str(b.title, "Title", { max: 200 }),
      description: str(b.description, "Description", { required: false, max: 4000 }),
      assigneeId: id(b.assigneeId, "assignee"),
      priority: str(b.priority, "Priority", { max: 10 }),
      dueDate: str(b.dueDate, "Due date", { max: 10 }),
      terms: b,
    }),
  };
});
