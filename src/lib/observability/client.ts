import { readPublicObservabilityEnv } from "@/config/env";
import { sentryOptions } from "./sentry-options";

/**
 * Browser error tracking (task T32, D-054), loaded on demand: the Sentry SDK is downloaded only when
 * NEXT_PUBLIC_SENTRY_DSN is set, so visitors pay nothing while error tracking is off.
 */
type SentryModule = typeof import("@sentry/nextjs");
let loading: Promise<SentryModule> | null = null;

export function loadSentry(): Promise<SentryModule> | null {
  const env = readPublicObservabilityEnv();
  if (!env.dsn) return null;
  loading ??= import("@sentry/nextjs").then((Sentry) => {
    Sentry.init(sentryOptions(env));
    return Sentry;
  });
  return loading;
}

/** Reports an error caught by an error boundary. Never throws. */
export function reportClientError(error: unknown): void {
  loadSentry()
    ?.then((Sentry) => Sentry.captureException(error))
    .catch(() => undefined);
}
