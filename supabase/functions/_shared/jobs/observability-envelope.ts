// GENERATED from src/lib/observability/envelope.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { ErrorReporter } from "./logger.ts";
import { scrubEvent, scrubText, type ScrubbableEvent } from "./observability-scrub.ts";

/**
 * Error reporting for the Edge Functions (task T32), without the Sentry SDK: one scrubbed event per error is
 * posted to Sentry's envelope endpoint. Runtime-neutral (Deno and Node). Off when SENTRY_DSN is not set.
 * Reporting never throws and never delays the function by more than the timeout.
 */

export interface ParsedDsn {
  dsn: string;
  publicKey: string;
  projectId: string;
  envelopeUrl: string;
}

/** DSN format: https://<public key>@<host>[/<path>]/<project id>. Returns null when it does not parse. */
export function parseDsn(dsn: string | undefined | null): ParsedDsn | null {
  if (!dsn) return null;
  let url: URL;
  try {
    url = new URL(dsn.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const publicKey = url.username;
  const parts = url.pathname.split("/").filter(Boolean);
  const projectId = parts.pop();
  if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
  const prefix = parts.length ? `/${parts.join("/")}` : "";
  return {
    dsn: dsn.trim(),
    publicKey,
    projectId,
    envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
  };
}

export interface ReportInput {
  /** Edge Function name, for example "send-outreach". Sent as the `function` tag. */
  service: string;
  /** Log event name, for example "outreach.send.failed". */
  event: string;
  error?: unknown;
  fields?: Record<string, unknown>;
}

function newEventId(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, "");
}

/** The event as Sentry expects it, already scrubbed. */
export function buildEvent(input: ReportInput, opts: { environment?: string; release?: string }) {
  const error = input.error;
  const event: ScrubbableEvent & Record<string, unknown> = {
    event_id: newEventId(),
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    logger: input.service,
    environment: opts.environment ?? "production",
    ...(opts.release ? { release: opts.release } : {}),
    transaction: input.service,
    tags: { function: input.service, event: input.event, runtime: "edge-function" },
    extra: input.fields ?? {},
  };
  if (error instanceof Error) {
    // Type and event name only: messages from databases and APIs can quote user data (names-only rule for
    // Edge Function logs, D-053).
    event.exception = { values: [{ type: error.name, value: input.event }] };
  } else {
    event.message = scrubText(input.event);
  }
  return scrubEvent(event);
}

export function buildEnvelope(dsn: ParsedDsn, event: Record<string, unknown>): string {
  const header = { event_id: event.event_id, sent_at: new Date().toISOString(), dsn: dsn.dsn };
  return `${JSON.stringify(header)}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}\n`;
}

export interface EnvelopeReporterOptions {
  dsn: string | undefined | null;
  service: string;
  environment?: string;
  release?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface EnvelopeReporter {
  /** True when a valid DSN is set. */
  enabled: boolean;
  /** Sends one error. Resolves to true when Sentry accepted it; never rejects. */
  capture(event: string, error?: unknown, fields?: Record<string, unknown>): Promise<boolean>;
  /** For logger.setErrorReporter: sends every error log line, without waiting. */
  logReporter: ErrorReporter;
  /** Waits for sends started by logReporter (call before the function returns). */
  flush(): Promise<void>;
}

export function createEnvelopeReporter(opts: EnvelopeReporterOptions): EnvelopeReporter {
  const parsed = parseDsn(opts.dsn);
  const doFetch = opts.fetch ?? globalThis.fetch;
  const pending = new Set<Promise<boolean>>();

  const capture = async (event: string, error?: unknown, fields?: Record<string, unknown>) => {
    if (!parsed) return false;
    try {
      const body = buildEnvelope(
        parsed,
        buildEvent(
          { service: opts.service, event, error, fields },
          { environment: opts.environment, release: opts.release },
        ),
      );
      const response = await doFetch(parsed.envelopeUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
          "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=doorstep-edge/1.0, sentry_key=${parsed.publicKey}`,
        },
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 3000),
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  return {
    enabled: parsed !== null,
    capture,
    logReporter: (event, fields) => {
      if (!parsed) return;
      const sending = capture(event, undefined, fields);
      pending.add(sending);
      void sending.finally(() => pending.delete(sending));
    },
    flush: async () => {
      await Promise.allSettled([...pending]);
    },
  };
}
