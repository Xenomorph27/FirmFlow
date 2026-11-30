import { api, id, notFound } from "@/lib/http";
import { getDocument } from "@/lib/documents";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

/** Text of one page (?n=3), so a cited source can be checked. */
export const GET = api<Ctx>(async (req, user, { params }) => {
  const doc = getDocument(user, id((await params).id));
  const n = id(new URL(req.url).searchParams.get("n"), "page");
  const page = db().prepare("SELECT page_no, text FROM doc_pages WHERE doc_id = ? AND page_no = ?").get(doc.id, n) as
    | { page_no: number; text: string }
    | undefined;
  if (!page) throw notFound("Page not found.");
  const items = db()
    .prepare("SELECT kind, label, amount FROM doc_items WHERE doc_id = ? AND page_no = ? ORDER BY id")
    .all(doc.id, n);
  return { filename: doc.filename, page_count: doc.page_count, ...page, items };
});
