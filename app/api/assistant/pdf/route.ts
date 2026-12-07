import { NextResponse } from "next/server";
import { api, badRequest } from "@/lib/http";
import { geminiConfigured } from "@/lib/ai/gemini";
import { extractPdf } from "@/lib/pdfask";

/** Reads a PDF's text and hands it back to the browser (nothing is stored; see lib/pdfask.ts). */
export const POST = api(async (req) => {
  if (!geminiConfigured()) return NextResponse.json({ error: "Gemini isn't set up yet (GEMINI_API_KEY)." }, { status: 503 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a PDF to attach.");
  return await extractPdf(file);
});
