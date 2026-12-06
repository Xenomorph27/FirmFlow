import { api, id, jsonBody, str } from "@/lib/http";
import { markRead, messages, postMessage } from "@/lib/chat";

type Ctx = { params: Promise<{ id: string }> };

/** Messages in a conversation; ?after=<id> returns only newer ones (polling). Marks them read. */
export const GET = api<Ctx>(async (req, user, { params }) => {
  const channelId = id((await params).id);
  const after = Math.max(0, Number(new URL(req.url).searchParams.get("after")) || 0);
  const list = messages(user, channelId, after);
  if (list.length) markRead(user, channelId, list[list.length - 1].id);
  return { messages: list };
});

export const POST = api<Ctx>(async (req, user, { params }) => {
  const channelId = id((await params).id);
  return { message: postMessage(user, channelId, str((await jsonBody(req)).body, "Message", { max: 4000 })) };
});
