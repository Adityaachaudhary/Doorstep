// GENERATED from src/lib/ai/groq-http.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { ChatCompletionFn, ChatResponse } from "./chat-provider.ts";

/**
 * Groq's OpenAI-compatible chat endpoint over plain fetch, for runtimes without the SDK (the Deno Edge
 * Functions). Retries, timeouts and logging stay in ChatCompletionProvider; this only makes the request.
 */
export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

export class GroqHttpError extends Error {
  constructor(readonly status: number) {
    super(`Groq request failed with HTTP ${status}`);
    this.name = "GroqHttpError";
  }
}

export function groqFetchCompletion(apiKey: string, fetchImpl: typeof fetch = fetch): ChatCompletionFn {
  return async (body, { signal }) => {
    const response = await fetchImpl(GROQ_CHAT_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    // The error carries the status only: response bodies can echo the prompt.
    if (!response.ok) throw new GroqHttpError(response.status);
    return (await response.json()) as ChatResponse;
  };
}
