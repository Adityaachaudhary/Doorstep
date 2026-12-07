import "server-only";
import Groq from "groq-sdk";
import { AI } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  AI_FAILED_MESSAGE,
  generateValidatedJson,
  type GenerateJsonInput,
  type GenerateTextInput,
  type LLMProvider,
} from "./provider";
import { httpStatusOf, isRetryableHttpError, TimeoutError, withRetry, withTimeout } from "./retry";

export interface ChatRequest {
  model: string;
  messages: Array<{ role: "system" | "user"; content: string }>;
  max_tokens: number;
  temperature: number;
  response_format?: { type: "json_object" };
}

export interface ChatResponse {
  choices: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
}

/** The one SDK call this adapter makes. Tests pass a fake to exercise retries and timeouts. */
export type ChatCompletionFn = (
  body: ChatRequest,
  options: { signal: AbortSignal; timeout: number },
) => Promise<ChatResponse>;

interface CompleteInput {
  system: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  json?: boolean;
  purpose?: string;
}

/** The only file allowed to import groq-sdk (enforced by ESLint). */
export class GroqProvider implements LLMProvider {
  private readonly create: ChatCompletionFn;
  private readonly model: string;
  private readonly wait?: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(opts: {
    model: string;
    apiKey?: string;
    create?: ChatCompletionFn;
    wait?: (ms: number) => Promise<void>;
    timeoutMs?: number;
  }) {
    if (opts.create) {
      this.create = opts.create;
    } else {
      // The SDK's own retries are off so this class controls retries, backoff and logging.
      const client = new Groq({ apiKey: opts.apiKey, maxRetries: 0 });
      this.create = (body, options) =>
        client.chat.completions.create({ ...body, stream: false }, options) as Promise<ChatResponse>;
    }
    this.model = opts.model;
    this.wait = opts.wait;
    this.timeoutMs = opts.timeoutMs ?? AI.timeoutMs;
  }

  private async complete(input: CompleteInput): Promise<string> {
    const body: ChatRequest = {
      model: this.model,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.prompt },
      ],
      max_tokens: input.maxTokens ?? AI.defaultMaxTokens,
      temperature: input.temperature ?? AI.defaultTemperature,
      ...(input.json ? { response_format: { type: "json_object" as const } } : {}),
    };

    let attempts = 0;
    const started = Date.now();
    try {
      const response = await withRetry(
        (attempt) => {
          attempts = attempt;
          return withTimeout(this.timeoutMs, (signal) =>
            this.create(body, { signal, timeout: this.timeoutMs }),
          );
        },
        {
          maxTries: AI.maxTries,
          baseDelayMs: AI.backoffBaseMs,
          isRetryable: isRetryableHttpError,
          wait: this.wait,
        },
      );
      // Usage and latency only, never content. Field names avoid "token": the logger redacts those keys.
      logger.info("ai.completion", {
        purpose: input.purpose,
        model: this.model,
        attempts,
        ms: Date.now() - started,
        usagePrompt: response.usage?.prompt_tokens,
        usageCompletion: response.usage?.completion_tokens,
        usageTotal: response.usage?.total_tokens,
      });
      return response.choices[0]?.message?.content ?? "";
    } catch (error) {
      const timedOut = error instanceof TimeoutError;
      logger.error("ai.failed", {
        purpose: input.purpose,
        model: this.model,
        attempts,
        ms: Date.now() - started,
        reason: timedOut ? "timeout" : "http",
        status: httpStatusOf(error),
      });
      throw new AppError(
        "AI_FAILED",
        timedOut
          ? "The AI service took too long to respond. Try again in a moment."
          : "The AI service is not responding. Try again in a moment.",
        error,
      );
    }
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    const text = (await this.complete(input)).trim();
    if (!text) {
      logger.error("ai.failed", { purpose: input.purpose, model: this.model, reason: "empty" });
      throw new AppError("AI_FAILED", AI_FAILED_MESSAGE);
    }
    return text;
  }

  generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    return generateValidatedJson(input, (system, prompt) =>
      this.complete({
        system,
        prompt,
        maxTokens: input.maxTokens,
        temperature: AI.jsonTemperature,
        json: true,
        purpose: input.purpose,
      }),
    );
  }
}
