import { loadSentry } from "@/lib/observability/client";

// Browser error tracking (task T32, D-054). Off unless NEXT_PUBLIC_SENTRY_DSN is set; then the SDK loads after
// the page starts. No session replay, no user data; every event is scrubbed before it leaves the browser.
void loadSentry()?.catch(() => undefined);

export function onRouterTransitionStart(href: string, navigationType: string): void {
  loadSentry()
    ?.then((Sentry) => Sentry.captureRouterTransitionStart(href, navigationType))
    .catch(() => undefined);
}
