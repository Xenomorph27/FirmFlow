import { api, id, jsonBody, str } from "@/lib/http";
import { recordEvent } from "@/lib/compliance/service";

type Ctx = { params: Promise<{ id: string }> };

/** Record an event (director change, allotment, charge…) and create the filing it triggers. */
export const POST = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  const itemId = recordEvent(user, {
    clientId: id((await params).id, "client"),
    ruleKey: str(b.ruleKey, "Filing", { max: 40 }),
    eventDate: str(b.eventDate, "Event date", { max: 10 }),
    note: str(b.note, "Note", { required: false, max: 1000 }),
  });
  return { id: itemId };
});
