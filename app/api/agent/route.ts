import { api, jsonBody } from "@/lib/http";
import { agentHistory, ask, clearHistory } from "@/lib/agent";
import { geminiConfigured, geminiModel } from "@/lib/ai/gemini";
import { AiUnavailable } from "@/lib/ai/provider";
import { NextResponse } from "next/server";

/** The current conversation, for the assistant drawer. */
export const GET = api(async (_req, user) => ({ messages: agentHistory(user), configured: geminiConfigured(), model: geminiModel() }));

/** Send a message to the agent. Returns its answer and any proposals waiting for confirmation. */
export const POST = api(async (req, user) => {
  const b = await jsonBody(req);
  try {
    return { message: await ask(user, typeof b.message === "string" ? b.message : "") };
  } catch (e) {
    if (e instanceof AiUnavailable) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
});

/** Start a new conversation (cancels proposals still waiting). */
export const DELETE = api(async (_req, user) => {
  clearHistory(user);
  return { ok: true };
});
