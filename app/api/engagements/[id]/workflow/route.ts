import { api, badRequest, jsonBody, str, id } from "@/lib/http";
import { partnerDecision, sendToPartner } from "@/lib/workflow";

type Ctx = { params: Promise<{ id: string }> };

export const POST = api<Ctx>(async (req, user, { params }) => {
  const engagementId = id((await params).id);
  const b = await jsonBody(req);
  const reason = str(b.reason, "Reason", { required: false, max: 1000 });
  switch (b.action) {
    case "send_to_partner":
      sendToPartner(user, engagementId);
      break;
    case "partner_approve":
      partnerDecision(user, engagementId, "approve", reason);
      break;
    case "partner_return":
      partnerDecision(user, engagementId, "return", reason);
      break;
    default:
      throw badRequest("Unknown action.");
  }
  return { ok: true };
});
