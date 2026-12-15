import type { Instrumentation } from "next";
import { readObservabilityEnv } from "@/config/env";
import { setErrorReporter } from "@/lib/logger";
import { sentryOptions } from "@/lib/observability/sentry-options";

/**
 * Server and edge startup (task T32, D-054). With SENTRY_DSN set, unhandled request errors and every
 * logger.error line go to Sentry, scrubbed. Without it the SDK is not even loaded and nothing is sent.
 */
let sentry: typeof import("@sentry/nextjs") | null = null;

export async function register() {
  const env = readObservabilityEnv();
  if (!env.dsn) return;
  sentry = await import("@sentry/nextjs");
  sentry.init(sentryOptions(env));
  // The fields are already redacted by the logger; the event name groups the issue in Sentry.
  setErrorReporter((event, fields) => {
    sentry?.captureMessage(event, { level: "error", tags: { event }, extra: fields });
  });
}

export const onRequestError: Instrumentation.onRequestError = (...args) => {
  sentry?.captureRequestError(...args);
};
