import { api, badRequest, id } from "@/lib/http";
import { listDocuments, saveUpload } from "@/lib/documents";
import { kickIndexer } from "@/lib/docs/indexer";

export const GET = api(async (req, user) => {
  kickIndexer(); // resumes anything left half-read (for example after a restart)
  const eng = new URL(req.url).searchParams.get("engagement");
  return { documents: listDocuments(user, eng ? id(eng, "engagement") : undefined) };
});

export const POST = api(async (req, user) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a file to upload.");
  const eng = form?.get("engagementId");
  const docId = await saveUpload(user, file, eng ? id(eng, "engagement") : null);
  return { id: docId };
});
