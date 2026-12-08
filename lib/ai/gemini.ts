import "server-only";
import { AiUnavailable } from "./provider";

/**
 * Google Gemini over REST (generateContent). Used by the Agent (function calling) and, for testing, by
 * "Ask a PDF with Gemini" (generateJson: one call, no tools; the PDF's text is sent to Google). The main
 * document assistant keeps using the engine in provider.ts (local Ollama by default), where documents stay
 * on the PC.
 *
 * .env.local:
 *   GEMINI_API_KEY=...                    (required)
 *   GEMINI_MODEL=gemini-3.5-flash-lite    (optional; any model ID from ai.google.dev that supports function calling)
 *   GEMINI_THINKING=medium                (optional; thinking level, "off" to leave it out)
 *   GEMINI_BASE_URL=...                   (optional; for testing against a local stub)
 */

export const geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY);
const baseUrl = () => (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");

export type Part = {
  text?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  thought?: boolean;
  thoughtSignature?: string;
  [k: string]: unknown;
};
export type Content = { role: "user" | "model"; parts: Part[] };
export type FunctionDeclaration = { name: string; description: string; parameters?: Record<string, unknown> };

type Response = {
  candidates?: { content?: Content; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
};

let thinkingRejected = false;

/** Sends one generateContent request; drops the thinking level once if the model doesn't take it. */
async function post(payload: Record<string, unknown>): Promise<Content> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiUnavailable("This needs a Gemini API key. Add GEMINI_API_KEY to .env.local (or Vercel) and restart FirmFlow.");
  const level = (process.env.GEMINI_THINKING || "medium").toLowerCase();
  const body = (withThinking: boolean) => {
    const gen = { ...((payload.generationConfig as Record<string, unknown>) ?? {}) };
    if (withThinking) gen.thinkingConfig = { thinkingLevel: level };
    return JSON.stringify({ ...payload, ...(Object.keys(gen).length ? { generationConfig: gen } : {}) });
  };

  const call = async (withThinking: boolean) => {
    let res: globalThis.Response;
    try {
      res = await fetch(`${baseUrl()}/models/${encodeURIComponent(geminiModel())}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: body(withThinking),
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new AiUnavailable("Can't reach the Gemini API. Check the internet connection.");
    }
    const json = (await res.json().catch(() => ({}))) as Response;
    return { res, json };
  };

  const useThinking = level !== "off" && !thinkingRejected;
  let { res, json } = await call(useThinking);
  // Older models don't take a thinking level: drop it once and remember.
  if (res.status === 400 && useThinking && /thinking/i.test(json.error?.message ?? "")) {
    thinkingRejected = true;
    ({ res, json } = await call(false));
  }
  if (res.status === 404) throw new AiUnavailable(`Gemini doesn't know the model "${geminiModel()}". Set GEMINI_MODEL to a current model ID.`);
  if (res.status === 401 || res.status === 403) throw new AiUnavailable("Gemini rejected the API key. Check GEMINI_API_KEY.");
  if (res.status === 429) throw new AiUnavailable("Gemini's rate limit was reached. Wait a minute and try again.");
  if (!res.ok) throw new AiUnavailable(`Gemini returned ${res.status}: ${json.error?.message ?? "no details"}`);
  if (json.promptFeedback?.blockReason) throw new AiUnavailable(`Gemini declined the request (${json.promptFeedback.blockReason}).`);
  const cand = json.candidates?.[0];
  if (cand?.finishReason === "MISSING_THOUGHT_SIGNATURE") throw new AiUnavailable("Gemini lost track of the tool-call conversation. Start a new conversation and try again.");
  if (!cand?.content?.parts?.length) throw new AiUnavailable(`Gemini returned no answer${cand?.finishReason ? ` (${cand.finishReason})` : ""}.`);
  return { role: "model", parts: cand.content.parts };
}

/** One generateContent call with function calling. Returns the model's content exactly as received (parts are echoed back verbatim). */
export async function generate(system: string, contents: Content[], tools: FunctionDeclaration[]): Promise<Content> {
  return post({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    tools: [{ functionDeclarations: tools }],
    toolConfig: { functionCallingConfig: { mode: "AUTO" } },
  });
}

/** One call with no tools, answered as plain text. */
export async function generateText(system: string, contents: Content[]): Promise<string> {
  const reply = await post({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.2 } });
  return reply.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
}

/** One call with no tools, answered as JSON matching the schema. */
export async function generateJson<T>(system: string, contents: Content[], schema: Record<string, unknown>): Promise<T> {
  const reply = await post({
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0 },
  });
  const raw = reply.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new AiUnavailable("Gemini's answer wasn't in the expected format. Try asking again.");
  }
}
