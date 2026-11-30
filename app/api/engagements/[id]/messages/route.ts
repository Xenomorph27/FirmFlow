import { api, jsonBody, str, id } from "@/lib/http";
import { postMessage } from "@/lib/workflow";

type Ctx = { params: Promise<{ id: string }> };

export const POST = api<Ctx>(async (req, user, { params }) => {
  const b = await jsonBody(req);
  postMessage(user, id((await params).id), str(b.body, "Message", { max: 4000 }));
  return { ok: true };
});
