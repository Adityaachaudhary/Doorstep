import "server-only";
import Groq from "groq-sdk";
import { ChatCompletionProvider, type ChatCompletionFn, type ChatResponse } from "./chat-provider";

export type { ChatCompletionFn, ChatRequest, ChatResponse } from "./chat-provider";

/** The only file allowed to import groq-sdk (enforced by ESLint). Retries and logging live in the base class. */
export class GroqProvider extends ChatCompletionProvider {
  constructor(opts: {
    model: string;
    apiKey?: string;
    create?: ChatCompletionFn;
    wait?: (ms: number) => Promise<void>;
    timeoutMs?: number;
  }) {
    let create = opts.create;
    if (!create) {
      // The SDK's own retries are off so the base class controls retries, backoff and logging.
      const client = new Groq({ apiKey: opts.apiKey, maxRetries: 0 });
      create = (body, options) =>
        client.chat.completions.create({ ...body, stream: false }, options) as Promise<ChatResponse>;
    }
    super({ model: opts.model, create, wait: opts.wait, timeoutMs: opts.timeoutMs });
  }
}
