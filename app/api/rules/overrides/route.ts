import { api, jsonBody, str } from "@/lib/http";
import { setOverride } from "@/lib/compliance/service";

/** Record a notified extension for one filing and period. */
export const POST = api(async (req, user) => {
  const b = await jsonBody(req);
  setOverride(user, {
    ruleKey: str(b.ruleKey, "Filing", { max: 40 }),
    period: str(b.period, "Period", { max: 60 }),
    dueDate: str(b.dueDate, "New due date", { max: 10 }),
    reason: str(b.reason, "Notification reference", { max: 300 }),
  });
  return { ok: true };
});
