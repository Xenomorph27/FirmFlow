import { api, id } from "@/lib/http";
import { removeOverride } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ id: string }> };

/** Withdraw an extension; open items go back to the rule's date. */
export const DELETE = api<Ctx>(async (_req, user, { params }) => {
  removeOverride(user, id((await params).id, "extension"));
  return { ok: true };
});
