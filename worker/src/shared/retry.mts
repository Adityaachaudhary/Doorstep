// GENERATED from src/lib/ai/retry.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/** Runtime-neutral retry and timeout helpers for provider calls (docs/rules.md section 7.2). */

export class TimeoutError extends Error {
  readonly ms: number;
  constructor(ms: number) {
    super(`Timed out after ${ms} ms`);
    this.name = "TimeoutError";
    this.ms = ms;
  }
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `run` with an abort signal and rejects with TimeoutError after `ms`.
 * The race makes the limit hold even if the callee ignores the signal.
 */
export async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeoutError(ms));
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface RetryOptions {
  maxTries: number;
  baseDelayMs: number;
  isRetryable: (error: unknown) => boolean;
  /** Injected in tests so backoff does not slow them down. */
  wait?: (ms: number) => Promise<void>;
}

/** Retries retryable failures with exponential backoff (base, 2x base, 4x base, ...). */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions): Promise<T> {
  const wait = opts.wait ?? sleep;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= opts.maxTries || !opts.isRetryable(error)) throw error;
      await wait(opts.baseDelayMs * 2 ** (attempt - 1));
    }
  }
}

/** HTTP 429 and 5xx are worth retrying; everything else (4xx, timeouts) is not. */
export function isRetryableHttpError(error: unknown): boolean {
  const status = httpStatusOf(error);
  return status === 429 || (status !== undefined && status >= 500);
}

export function httpStatusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}
