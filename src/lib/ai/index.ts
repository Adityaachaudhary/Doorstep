import "server-only";
import { getServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { GroqProvider } from "./groq";
import type { LLMProvider } from "./provider";

/** Returns the configured LLM provider. Today that is Groq; swap here when the provider changes. */
export function getLLM(): LLMProvider {
  const env = getServerEnv();
  if (!env.GROQ_API_KEY || !env.GROQ_MODEL) {
    throw new AppError("FEATURE_DISABLED", "AI is not configured yet. Set GROQ_API_KEY and GROQ_MODEL.");
  }
  return new GroqProvider({ apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL });
}

export type { GenerateJsonInput, GenerateTextInput, LLMProvider } from "./provider";
