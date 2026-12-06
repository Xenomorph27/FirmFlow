import { api, badRequest, id, jsonBody } from "@/lib/http";
import { actOnPayout, type PayoutAction } from "@/lib/billing";

type Ctx = { params: Promise<{ id: string }> };
const ACTIONS: PayoutAction[] = ["adjust", "approve", "unapprove", "paid"];

/** { action: adjust (amount) | approve | unapprove | paid (paidOn, ref) } */
export const PATCH = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  if (!ACTIONS.includes(b.action as PayoutAction)) throw badRequest("Unknown action.");
  actOnPayout(user, id((await params).id, "payout"), b.action as PayoutAction, { amount: b.amount, paidOn: b.paidOn, ref: b.ref });
  return { ok: true };
});
