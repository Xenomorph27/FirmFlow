import { api, badRequest, jsonBody, str, id, HttpError } from "@/lib/http";
import { getDocument } from "@/lib/documents";
import { answerQuestion } from "@/lib/docs/answer";
import { AiUnavailable, localModelHere, withGemini } from "@/lib/ai/provider";
import { kickIndexer } from "@/lib/docs/indexer";
import { db, now } from "@/lib/db";

// Planning and writing an answer are two model calls; on the hosted demo both go to Gemini.
export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };

/** This user's conversation about the document. */
export const GET = api<Ctx>(async (_req, user, { params }) => {
  const doc = getDocument(user, id((await params).id));
  const rows = db()
    .prepare("SELECT id, role, content, meta, created_at FROM assistant_messages WHERE doc_id = ? AND user_id = ? ORDER BY id")
    .all(doc.id, user.id) as { id: number; role: string; content: string; meta: string; created_at: number }[];
  return { messages: rows.map((r) => ({ ...r, meta: JSON.parse(r.meta) })) };
});

export const POST = api<Ctx>(async (req, user, { params }) => {
  const doc = getDocument(user, id((await params).id));
  if (doc.status !== "ready") {
    kickIndexer();
    throw badRequest("This document is still being read. Ask again when it shows Ready.");
  }
  const question = str((await jsonBody(req)).question, "Question", { max: 1000 });
  let result;
  try {
    // The hosted demo has no local model; the built-in sample files (made-up data) are answered by Gemini there.
    const ask = () => answerQuestion(doc.id, question);
    result = doc.sample && !localModelHere() ? await withGemini(ask) : await ask();
  } catch (e) {
    if (e instanceof AiUnavailable) throw new HttpError(503, e.message);
    throw e;
  }
  const add = db().prepare(
    "INSERT INTO assistant_messages (doc_id, user_id, role, content, meta, created_at) VALUES (?,?,?,?,?,?)",
  );
  add.run(doc.id, user.id, "user", question, "{}", now());
  add.run(doc.id, user.id, "assistant", result.answer, JSON.stringify(result.meta), now());
  return result;
});
