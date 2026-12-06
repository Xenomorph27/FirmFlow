import { api, badRequest, id, jsonBody, str } from "@/lib/http";
import { chatPeople, createChannel, listChannels, openDm } from "@/lib/chat";

/** Conversations with unread counts (also used for the header badge). */
export const GET = api(async (_req, user) => {
  const channels = listChannels(user);
  return { channels, unread: channels.reduce((n, c) => n + c.unread, 0), people: chatPeople(user) };
});

/** Create a channel ({ name, topic }) or open a direct message ({ userId }). Returns the conversation id. */
export const POST = api(async (req, user) => {
  const b = await jsonBody(req);
  if (b.userId !== undefined) return { id: openDm(user, id(b.userId, "userId")) };
  if (typeof b.name === "string") return { id: createChannel(user, str(b.name, "Channel name", { max: 60 }), typeof b.topic === "string" ? b.topic : "") };
  throw badRequest("Say which channel to create or who to message.");
});
