import type { ObservabilityEnv } from "@/config/env";
import { scrubBreadcrumbs, scrubEvent, type ScrubbableBreadcrumb, type ScrubbableEvent } from "./scrub";

/**
 * Sentry settings shared by the server, edge and browser setups (task T32, D-054). Privacy first:
 * no default PII (no IP, cookies or user), no session replay, every event and breadcrumb scrubbed.
 */
export function sentryOptions(env: ObservabilityEnv) {
  return {
    dsn: env.dsn,
    enabled: Boolean(env.dsn),
    environment: env.environment,
    sendDefaultPii: false,
    tracesSampleRate: env.tracesSampleRate,
    // Logs reach Sentry only through logger.error (already redacted); the SDK's own log capture stays off.
    enableLogs: false,
    maxBreadcrumbs: 30,
    beforeSend<T extends ScrubbableEvent>(event: T): T {
      return scrubEvent(event);
    },
    beforeSendTransaction<T extends ScrubbableEvent>(event: T): T {
      return scrubEvent(event);
    },
    beforeBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T | null {
      return (scrubBreadcrumbs([crumb])?.[0] as T | undefined) ?? null;
    },
  };
}
