// Error reporting for Edge Functions (task T32, D-054). With SENTRY_DSN set as a function secret, failures
// and every logger.error line from the shared code go to Sentry, scrubbed, as type and event name only.
// Without it nothing is sent. Hand-written (not generated): it reads Deno.env.
import { json } from "./auth.ts";
import { setErrorReporter } from "./jobs/logger.ts";
import { createEnvelopeReporter, type EnvelopeReporter } from "./jobs/observability-envelope.ts";

export type Reporter = EnvelopeReporter;

/** Deno.serve with error reporting: unhandled errors become a 500 and a report; reports are sent before returning. */
export function serveReported(
  service: string,
  handler: (req: Request, report: Reporter) => Promise<Response>,
): void {
  const reporter = createEnvelopeReporter({
    dsn: Deno.env.get("SENTRY_DSN"),
    service,
    environment: Deno.env.get("SENTRY_ENVIRONMENT") ?? "production",
  });
  setErrorReporter(reporter.logReporter);

  Deno.serve(async (req) => {
    try {
      return await handler(req, reporter);
    } catch (error) {
      const event = `${service}.unhandled`;
      console.error(JSON.stringify({ event, name: error instanceof Error ? error.name : "unknown" }));
      await reporter.capture(event, error);
      return json({ error: "internal" }, 500);
    } finally {
      await reporter.flush();
    }
  });
}
