import fs from "node:fs";
import { api, id } from "@/lib/http";
import { getDocument, storedPath } from "@/lib/documents";

type Ctx = { params: Promise<{ id: string }> };

/** Downloads the original upload. */
export const GET = api<Ctx>(async (_req, user, { params }) => {
  const doc = getDocument(user, id((await params).id));
  const bytes = fs.readFileSync(storedPath(doc.id));
  const name = encodeURIComponent(doc.filename);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
    },
  });
});
