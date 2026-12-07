import { NextResponse } from "next/server";
import { api, badRequest, jsonBody } from "@/lib/http";
import { AiUnavailable } from "@/lib/ai/provider";
import { askPdf } from "@/lib/pdfask";

export const maxDuration = 120;

/** One question about an attached PDF: the browser sends the PDF's text with the question (lib/pdfask.ts). */
export const POST = api(async (req) => {
  const b = await jsonBody<{ name?: unknown; pages?: unknown; truncated?: unknown; question?: unknown; history?: unknown }>(req);
  if (!Array.isArray(b.pages) || !b.pages.every((p) => typeof p === "string")) throw badRequest("Attach the PDF again.");
  const history = Array.isArray(b.history)
    ? b.history
        .filter((h): h is { q: string; a: string } => typeof h?.q === "string" && typeof h?.a === "string")
        .map((h) => ({ q: h.q, a: h.a }))
    : [];
  try {
    return await askPdf(
      { name: typeof b.name === "string" ? b.name : "document.pdf", pages: b.pages as string[], truncated: b.truncated === true },
      typeof b.question === "string" ? b.question : "",
      history,
    );
  } catch (e) {
    if (e instanceof AiUnavailable) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
});
