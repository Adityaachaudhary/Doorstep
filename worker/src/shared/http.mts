// GENERATED from src/lib/jobs-sources/http.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { JOB_SOURCES } from "./constants.mts";
import { isRetryableHttpError, withRetry, withTimeout } from "./retry.mts";

/**
 * HTTP for job source adapters (docs/rules.md section 7): GET only, a timeout on every request, an honest
 * user agent, and retries with exponential backoff for 429 and 5xx only. Runtime-neutral (plain fetch),
 * so the same code can run in Supabase Edge Functions (T13).
 */

// Plain fields, not constructor parameter properties: the scraper worker runs this file with Node's type
// stripping, which supports only erasable TypeScript syntax (T29).
export class SourceHttpError extends Error {
  readonly status: number;
  readonly source: string;
  constructor(status: number, source: string) {
    super(`${source} answered HTTP ${status}`);
    this.name = "SourceHttpError";
    this.status = status;
    this.source = source;
  }
}

export interface SourceHttpOptions {
  /** For example "Doorstep/1.0 (+https://doorstep.example)". */
  userAgent: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxTries?: number;
  /** Injected in tests so backoff does not slow them down. */
  wait?: (ms: number) => Promise<void>;
}

export function doorstepUserAgent(appUrl: string): string {
  return `Doorstep/1.0 (job search; +${appUrl})`;
}

/** GETs `url` and parses JSON. Throws SourceHttpError for non-2xx answers after any retries. */
export async function getJson(source: string, url: string, opts: SourceHttpOptions): Promise<unknown> {
  return get(source, url, opts, "application/json", (r) => r.json() as Promise<unknown>);
}

/** GETs `url` as text (RSS and Atom feeds, T38). Same timeout, retries and errors as getJson. */
export async function getText(source: string, url: string, opts: SourceHttpOptions): Promise<string> {
  return get(source, url, opts, "application/rss+xml, application/atom+xml, application/xml, text/xml", (r) =>
    r.text(),
  );
}

async function get<T>(
  source: string,
  url: string,
  opts: SourceHttpOptions,
  accept: string,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const doFetch = opts.fetchImpl ?? fetch;
  return withRetry(
    () =>
      withTimeout(opts.timeoutMs ?? JOB_SOURCES.timeoutMs, async (signal) => {
        const response = await doFetch(url, {
          method: "GET",
          headers: { Accept: accept, "User-Agent": opts.userAgent },
          signal,
        });
        if (!response.ok) {
          // Drain the body so the connection can be reused; its content is not needed.
          await response.text().catch(() => "");
          throw new SourceHttpError(response.status, source);
        }
        return read(response);
      }),
    {
      maxTries: opts.maxTries ?? JOB_SOURCES.maxTries,
      baseDelayMs: JOB_SOURCES.retryBaseDelayMs,
      isRetryable: isRetryableHttpError,
      wait: opts.wait,
    },
  );
}

/** A short, safe reason for logs and job_sync_runs: the HTTP status or the error kind, never a body. */
export function failureReason(error: unknown): string {
  if (error instanceof SourceHttpError) return `http_${error.status}`;
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  if (error instanceof SyntaxError) return "bad_json";
  return "network";
}

/** Keeps only https links; anything else is dropped so it can never be rendered as a link. */
export function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
