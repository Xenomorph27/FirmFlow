import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The AI connector. Default is the local Ollama model, so documents never leave the PC.
 * Settings (all optional) go in .env.local:
 *   AI_PROVIDER=ollama | anthropic
 *   OLLAMA_URL=http://localhost:11434   OLLAMA_MODEL=qwen3.5:9b   OLLAMA_NUM_CTX=8192
 *   ANTHROPIC_API_KEY=...               ANTHROPIC_MODEL=claude-sonnet-5-5
 */
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type JsonSchema = Record<string, unknown>;

export class AiUnavailable extends Error {}

const provider = () => (process.env.AI_PROVIDER ?? "ollama").toLowerCase();
const ollamaUrl = () => process.env.OLLAMA_URL ?? "http://localhost:11434";
export const ollamaModel = () => process.env.OLLAMA_MODEL ?? "qwen3.5:9b";

/** False on the hosted demo, which has no local model to reach (unless OLLAMA_URL points at one). */
export const localModelHere = () => provider() !== "ollama" || !(process.env.VERCEL && !process.env.OLLAMA_URL);

/**
 * Runs fn with Gemini answering every chat/chatJson call made inside it. Used only for the built-in sample
 * files on the hosted demo (made-up data, see lib/samples.ts); a firm's own documents never take this path.
 */
const viaGemini = new AsyncLocalStorage<true>();
export const withGemini = <T,>(fn: () => Promise<T>): Promise<T> => viaGemini.run(true, fn);

async function gemini(messages: ChatMessage[], schema?: JsonSchema): Promise<unknown> {
  const { generateJson, generateText } = await import("./gemini");
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? ("model" as const) : ("user" as const), parts: [{ text: m.content }] }));
  return schema ? generateJson(system, contents, schema) : generateText(system, contents);
}

/**
 * Loads the local model in the background so the first document question doesn't wait for it
 * (a cold load of the 9B model takes a minute or two; Ollama then keeps it for 30 minutes).
 */
export function warmLocalModel() {
  if (provider() !== "ollama" || (process.env.VERCEL && !process.env.OLLAMA_URL)) return;
  fetch(`${ollamaUrl()}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Same context size as real requests, or Ollama would load the model again for the first question.
    body: JSON.stringify({ model: ollamaModel(), keep_alive: "30m", options: { num_ctx: Number(process.env.OLLAMA_NUM_CTX ?? 8192) } }),
    signal: AbortSignal.timeout(300_000),
  }).catch(() => {});
}

/** Plain-text completion. */
export async function chat(messages: ChatMessage[], opts: { maxTokens?: number } = {}): Promise<string> {
  if (viaGemini.getStore()) return (await gemini(messages)) as string;
  return provider() === "anthropic" ? anthropic(messages, undefined, opts.maxTokens) : ollama(messages);
}

/** Completion constrained to a JSON schema; returns the parsed object. */
export async function chatJson<T>(messages: ChatMessage[], schema: JsonSchema): Promise<T> {
  if (viaGemini.getStore()) return (await gemini(messages, schema)) as T;
  const raw =
    provider() === "anthropic" ? await anthropic(messages, schema) : await ollama(messages, schema);
  const cleaned = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error("The model did not return valid JSON.");
  }
}

/** Short description of the active engine and whether it is reachable. */
export async function aiStatus(): Promise<{ ok: boolean; engine: string; detail: string; calm?: boolean }> {
  if (provider() === "anthropic") {
    const ok = Boolean(process.env.ANTHROPIC_API_KEY);
    return {
      ok,
      engine: `Claude API (${process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5"})`,
      detail: ok ? "API key set; documents are sent to Anthropic." : "ANTHROPIC_API_KEY is not set.",
    };
  }
  const engine = `Local model (${ollamaModel()})`;
  if (process.env.VERCEL && !process.env.OLLAMA_URL)
    return {
      ok: false,
      calm: true,
      engine,
      detail:
        "Document answers run on a model inside the firm's own PC, so documents never leave it. This hosted demo has no such PC, so it answers questions on the sample files (made-up data) with Gemini instead. Your own files need FirmFlow on the office machine.",
    };
  try {
    const res = await fetch(`${ollamaUrl()}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const tags = (await res.json()) as { models?: { name: string }[] };
    const has = tags.models?.some((m) => m.name === ollamaModel() || m.name === `${ollamaModel()}:latest`);
    return has
      ? { ok: true, engine, detail: "Running on this PC; documents stay local." }
      : { ok: false, engine, detail: `Ollama is running but the model isn't installed. Run: ollama pull ${ollamaModel()}` };
  } catch {
    return { ok: false, engine, detail: "Ollama isn't running. Start the Ollama app, then try again." };
  }
}

async function ollama(messages: ChatMessage[], schema?: JsonSchema): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${ollamaUrl()}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ollamaModel(),
        messages,
        stream: false,
        think: false,
        format: schema,
        keep_alive: "30m",
        // Ollama's default context is tiny and truncates silently; 8k fits one page plus output
        // while leaving GPU memory for the model itself.
        options: { num_ctx: Number(process.env.OLLAMA_NUM_CTX ?? 8192), temperature: 0 },
      }),
      signal: AbortSignal.timeout(10 * 60_000),
    });
  } catch {
    throw new AiUnavailable("Can't reach Ollama. Is the Ollama app running?");
  }
  const json = (await res.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
  if (!res.ok || json.error) throw new AiUnavailable(json.error ?? `Ollama returned ${res.status}.`);
  return json.message?.content ?? "";
}

async function anthropic(messages: ChatMessage[], schema?: JsonSchema, maxTokens = 2048): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new AiUnavailable("ANTHROPIC_API_KEY is not set in .env.local.");
  const system = messages.filter((m) => m.role === "system").map((m) => m.content);
  if (schema) system.push(`Reply with JSON only, matching this JSON schema:\n${JSON.stringify(schema)}`);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5",
      max_tokens: maxTokens,
      system: system.join("\n\n"),
      messages: messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content })),
    }),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    content?: { type: string; text?: string }[];
    error?: { message?: string };
  };
  if (!res.ok) throw new AiUnavailable(json.error?.message ?? `Claude API returned ${res.status}.`);
  return (json.content ?? []).map((c) => c.text ?? "").join("");
}
