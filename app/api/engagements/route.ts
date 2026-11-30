import { api, jsonBody, str, id } from "@/lib/http";
import { createEngagement } from "@/lib/workflow";
import { listEngagements } from "@/lib/access";

export const GET = api(async (req, user) => {
  const url = new URL(req.url);
  return {
    engagements: listEngagements(user, {
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    }),
  };
});

export const POST = api(async (req, user) => {
  const b = await jsonBody(req);
  const engagementId = createEngagement(user, {
    title: str(b.title, "Title", { max: 200 }),
    clientName: str(b.clientName, "Client", { max: 200 }),
    clientGstin: str(b.clientGstin, "GSTIN", { required: false, max: 15 }),
    managerId: id(b.managerId, "manager"),
    partnerId: b.partnerId ? id(b.partnerId, "partner") : undefined,
    deadline: str(b.deadline, "Deadline", { max: 10 }),
    fee: Number(b.fee ?? 0),
    instructions: str(b.instructions, "Instructions", { required: false }),
  });
  return { id: engagementId };
});
