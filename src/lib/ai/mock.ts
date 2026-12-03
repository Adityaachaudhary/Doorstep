import {
  generateValidatedJson,
  type GenerateJsonInput,
  type GenerateTextInput,
  type LLMProvider,
} from "./provider";

/** Deterministic provider for tests and local development without a Groq key. */
export class MockLLM implements LLMProvider {
  private readonly jsonQueue: unknown[];
  private readonly text: string;
  readonly calls: Array<{ kind: "text" | "json"; prompt: string }> = [];

  constructor(opts?: { json?: unknown[]; text?: string }) {
    this.jsonQueue = [...(opts?.json ?? [])];
    this.text = opts?.text ?? "[mock text]";
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    this.calls.push({ kind: "text", prompt: input.prompt });
    return this.text;
  }

  generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    return generateValidatedJson(input, async (_system, prompt) => {
      this.calls.push({ kind: "json", prompt });
      const next = this.jsonQueue.shift();
      return typeof next === "string" ? next : JSON.stringify(next ?? {});
    });
  }
}
