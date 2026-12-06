import { api, jsonBody } from "@/lib/http";
import { createForm } from "@/lib/forms";

/** Start a form from a template, prefilled from what FirmFlow knows about the client or filing. */
export const POST = api(async (req, user) => {
  const b = await jsonBody(req);
  const id = createForm(user, {
    template: String(b.template ?? ""),
    clientId: b.clientId ? Number(b.clientId) : undefined,
    complianceId: b.complianceId ? Number(b.complianceId) : undefined,
    period: typeof b.period === "string" ? b.period : undefined,
  });
  return { id };
});
