import { api, id, jsonBody } from "@/lib/http";
import { saveClientProfile } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ id: string }> };

/** Save (or create) the client's compliance profile and re-sync its calendar. */
export const PUT = api<Ctx>(async (req, user, { params }) => ({
  id: saveClientProfile(user, id((await params).id, "client"), await jsonBody(req)),
}));
