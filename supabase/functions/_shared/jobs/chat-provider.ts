// GENERATED from src/lib/ai/chat-provider.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { AI } from "./constants.ts";
import { AppError } from "./errors.ts";
import { logger } from "./logger.ts";
import {
  AI_FAILED_MESSAGE,
  generateValidatedJson,
  type GenerateJsonInput,
  type GenerateTextInput,
  type LLMProvider,
} from "./ai-provider.ts";
import { httpStatusOf, isRetryableHttpError, TimeoutError, withRetry, withTimeout } from "./retry.ts";

/** Runtime-neutral (Node and the Deno Edge Functions): no SDK, no server-only imports. */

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

/** The one transport call the provider makes. Tests pass a fake to exercise retries and timeouts. */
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

/**
 * Chat-completion provider for any OpenAI-compatible API: retries, timeouts, usage logging and JSON
 * validation. The transport (`create`) is injected: the Groq SDK on the server (groq.ts), plain fetch in the
 * Edge Functions (groq-http.ts), a fake in tests.
 */
export class ChatCompletionProvider implements LLMProvider {
  private readonly create: ChatCompletionFn;
  private readonly model: string;
  private readonly wait?: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(opts: {
    model: string;
    create: ChatCompletionFn;
    wait?: (ms: number) => Promise<void>;
    timeoutMs?: number;
  }) {
    this.create = opts.create;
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
