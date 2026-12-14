// GENERATED from src/lib/ai/provider.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { ZodType } from "npm:zod@4.6.7";
import { AppError } from "./errors.ts";
import { logger } from "./logger.ts";

/**
 * All model calls go through this interface (docs/rules.md section 8).
 * Groq is the first implementation. Replace it without touching features.
 */
export interface LLMProvider {
  generateText(input: GenerateTextInput): Promise<string>;
  generateJson<T>(input: GenerateJsonInput<T>): Promise<T>;
}

export interface GenerateTextInput {
  system: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  /** Prompt id and version for usage logs, for example "resume.structure@v1". Never content. */
  purpose?: string;
}

export interface GenerateJsonInput<T> {
  system: string;
  prompt: string;
  schema: ZodType<T>;
  maxTokens?: number;
  purpose?: string;
}

export const AI_FAILED_MESSAGE = "The AI response could not be used. Try again in a moment.";

/**
 * Shared JSON generation with validation and ONE repair retry.
 * `complete` is the provider-specific call that asks for JSON text.
 */
export async function generateValidatedJson<T>(
  input: GenerateJsonInput<T>,
  complete: (system: string, prompt: string) => Promise<string>,
): Promise<T> {
  const parse = (raw: string): { ok: true; data: T } | { ok: false; reason: string } => {
    let json: unknown;
    try {
      json = JSON.parse(stripCodeFence(raw));
    } catch {
      return { ok: false, reason: "The output was not valid JSON." };
    }
    const result = input.schema.safeParse(json);
    if (result.success) return { ok: true, data: result.data };
    return {
      ok: false,
      // Sent back to the model in the repair prompt only; never logged.
      reason: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  };

  const first = parse(await complete(input.system, input.prompt));
  if (first.ok) {
    logger.info("ai.json", { purpose: input.purpose, attempts: 1, valid: true });
    return first.data;
  }

  const repairPrompt =
    `${input.prompt}\n\nYour previous answer was rejected: ${first.reason}\n` +
    "Return only corrected JSON that matches the required shape. No commentary.";
  const second = parse(await complete(input.system, repairPrompt));
  logger.info("ai.json", { purpose: input.purpose, attempts: 2, valid: second.ok });
  if (second.ok) return second.data;

  throw new AppError("AI_FAILED", AI_FAILED_MESSAGE);
}

export function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1] ?? trimmed;
}
