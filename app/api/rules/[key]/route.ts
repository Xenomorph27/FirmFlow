import { api, jsonBody } from "@/lib/http";
import { openPeriods, updateRule } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ key: string }> };

/** Periods of this rule that still have open items (choices for an extension). */
export const GET = api<Ctx>(async (_req, _user, { params }) => ({ periods: openPeriods((await params).key) }));

/** Edit a rule's due-date settings, applicability or on/off switch. */
export const PATCH = api<Ctx>(async (req, user, { params }) => {
  updateRule(user, (await params).key, await jsonBody(req));
  return { ok: true };
});
