import fs from "node:fs";
import { api, id } from "@/lib/http";
import { getDocument, storedFile } from "@/lib/documents";

type Ctx = { params: Promise<{ id: string }> };

/** Downloads the original upload. */
export const GET = api<Ctx>(async (req, user, { params }) => {
  const doc = getDocument(user, id((await params).id));
  const file = storedFile(doc.id);
  // Pre-loaded samples are the public files themselves.
  if ("url" in file) return Response.redirect(new URL(file.url, req.url), 302);
  const bytes = fs.readFileSync(file.path);
  const name = encodeURIComponent(doc.filename);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
    },
  });
});
