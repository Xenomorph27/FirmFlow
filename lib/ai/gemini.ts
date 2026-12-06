import "server-only";
import { AiUnavailable } from "./provider";

/**
 * Google Gemini over REST (generateContent with function calling). Used by the Agent only; the document
 * assistant keeps using the engine in provider.ts (local Ollama by default).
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

/** One generateContent call. Returns the model's content exactly as received (parts are echoed back verbatim). */
export async function generate(system: string, contents: Content[], tools: FunctionDeclaration[]): Promise<Content> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiUnavailable("The agent needs a Gemini API key. Add GEMINI_API_KEY to .env.local and restart FirmFlow.");
  const level = (process.env.GEMINI_THINKING || "medium").toLowerCase();
  const body = (withThinking: boolean) =>
    JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      tools: [{ functionDeclarations: tools }],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      ...(withThinking ? { generationConfig: { thinkingConfig: { thinkingLevel: level } } } : {}),
    });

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
  if (res.status === 404) throw new AiUnavailable(`Gemini doesn't know the model "${geminiModel()}". Set GEMINI_MODEL in .env.local to a current model ID.`);
  if (res.status === 401 || res.status === 403) throw new AiUnavailable("Gemini rejected the API key. Check GEMINI_API_KEY in .env.local.");
  if (res.status === 429) throw new AiUnavailable("Gemini's rate limit was reached. Wait a minute and try again.");
  if (!res.ok) throw new AiUnavailable(`Gemini returned ${res.status}: ${json.error?.message ?? "no details"}`);
  if (json.promptFeedback?.blockReason) throw new AiUnavailable(`Gemini declined the request (${json.promptFeedback.blockReason}).`);
  const cand = json.candidates?.[0];
  if (cand?.finishReason === "MISSING_THOUGHT_SIGNATURE") throw new AiUnavailable("Gemini lost track of the tool-call conversation. Start a new conversation and try again.");
  if (!cand?.content?.parts?.length) throw new AiUnavailable(`Gemini returned no answer${cand?.finishReason ? ` (${cand.finishReason})` : ""}.`);
  return { role: "model", parts: cand.content.parts };
}
