import Groq from "groq-sdk";
import { requireEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  generateValidatedJson,
  type GenerateJsonInput,
  type GenerateTextInput,
  type LLMProvider,
} from "./provider";

const TIMEOUT_MS = 45_000;
const MAX_TRIES = 3;

function isRetryable(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 429 || (typeof status === "number" && status >= 500);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The only file allowed to import groq-sdk (enforced by ESLint). */
export class GroqProvider implements LLMProvider {
  private readonly client: Groq;
  private readonly model: string;

  constructor(opts?: { apiKey?: string; model?: string }) {
    this.client = new Groq({ apiKey: opts?.apiKey ?? requireEnv("GROQ_API_KEY"), maxRetries: 0 });
    this.model = opts?.model ?? requireEnv("GROQ_MODEL");
  }

  private async complete(input: {
    system: string;
    prompt: string;
    maxTokens?: number;
    temperature?: number;
    json?: boolean;
  }): Promise<string> {
    const started = Date.now();
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      try {
        const response = await this.client.chat.completions.create(
          {
            model: this.model,
            messages: [
              { role: "system", content: input.system },
              { role: "user", content: input.prompt },
            ],
            max_tokens: input.maxTokens ?? 2000,
            temperature: input.temperature ?? 0.3,
            ...(input.json ? { response_format: { type: "json_object" as const } } : {}),
          },
          { timeout: TIMEOUT_MS },
        );
        // Log usage and latency only, never content.
        logger.info("ai.completion", {
          model: this.model,
          ms: Date.now() - started,
          totalTokens: response.usage?.total_tokens,
        });
        return response.choices[0]?.message?.content ?? "";
      } catch (error) {
        if (attempt < MAX_TRIES && isRetryable(error)) {
          await sleep(500 * 2 ** (attempt - 1));
          continue;
        }
        logger.error("ai.failed", { attempt, status: (error as { status?: number } | null)?.status });
        throw new AppError("AI_FAILED", "The AI service is not responding. Please try again.", error);
      }
    }
    throw new AppError("AI_FAILED", "The AI service is not responding. Please try again.");
  }

  generateText(input: GenerateTextInput): Promise<string> {
    return this.complete(input);
  }

  generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    return generateValidatedJson(input, (system, prompt) =>
      this.complete({ system, prompt, maxTokens: input.maxTokens, temperature: 0.1, json: true }),
    );
  }
}
