// GENERATED from src/lib/observability/scrub.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { redact, redactEmail } from "./logger.ts";

/**
 * Removes personal data from an error-tracking event before it leaves the app (task T32, rules.md 7 and 10).
 * Runtime-neutral: used by the Sentry SDK in Next.js (beforeSend) and by the Edge Function reporter.
 * Kept: error type, redacted message, stack frames, route, event name, codes. Dropped: user, IP, cookies,
 * headers, request body, query strings, console breadcrumbs. Email addresses are masked everywhere.
 */

/** The parts of a Sentry event this module touches. Other fields pass through unchanged. */
export interface ScrubbableEvent {
  message?: string | { message?: string; formatted?: string; params?: unknown[] };
  user?: unknown;
  server_name?: string;
  request?: {
    url?: string;
    method?: string;
    headers?: unknown;
    cookies?: unknown;
    data?: unknown;
    query_string?: unknown;
    env?: unknown;
  };
  exception?: { values?: Array<{ type?: string; value?: string; stacktrace?: { frames?: unknown[] } }> };
  breadcrumbs?: ScrubbableBreadcrumb[] | { values?: ScrubbableBreadcrumb[] };
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  transaction?: string;
  spans?: Array<{ description?: string; data?: Record<string, unknown> }>;
}

export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

/** Path segments that are secrets in the URL itself: the opt-out token (T23). */
const SECRET_PATHS: Array<[RegExp, string]> = [[/\/optout\/[^/?#]+/g, "/optout/[token]"]];

/** Keeps origin and path, drops query and fragment (OAuth codes, Stripe session ids), hides secret paths. */
export function scrubUrl(url: string): string {
  let out = url.split(/[?#]/)[0] ?? "";
  for (const [pattern, replacement] of SECRET_PATHS) out = out.replace(pattern, replacement);
  return redactEmail(out);
}

/** Text from error messages: emails masked, cut to a safe length. */
export function scrubText(text: string): string {
  return redactEmail(text).slice(0, 500);
}

function scrubBreadcrumb(crumb: ScrubbableBreadcrumb): ScrubbableBreadcrumb | null {
  // Console lines are our own logs (already in the host logs) or third-party noise: never sent.
  if (crumb.category === "console") return null;
  const out: ScrubbableBreadcrumb = { category: crumb.category };
  if (crumb.message) out.message = scrubText(crumb.message);
  if (crumb.data) {
    const data: Record<string, unknown> = {};
    for (const key of ["url", "from", "to"]) {
      const value = crumb.data[key];
      if (typeof value === "string") data[key] = scrubUrl(value);
    }
    for (const key of ["method", "status_code"]) {
      if (crumb.data[key] !== undefined) data[key] = crumb.data[key];
    }
    out.data = data;
  }
  return out;
}

export function scrubBreadcrumbs(
  crumbs: ScrubbableBreadcrumb[] | { values?: ScrubbableBreadcrumb[] } | undefined,
): ScrubbableBreadcrumb[] | undefined {
  const list = Array.isArray(crumbs) ? crumbs : crumbs?.values;
  if (!list) return undefined;
  return list.map(scrubBreadcrumb).filter((c): c is ScrubbableBreadcrumb => c !== null);
}

/** Returns a new event with personal data removed. */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const out: T = { ...event };
  delete out.user;
  delete out.server_name;

  if (typeof out.message === "string") out.message = scrubText(out.message);
  else if (out.message) {
    out.message = {
      message: out.message.message ? scrubText(out.message.message) : undefined,
      formatted: out.message.formatted ? scrubText(out.message.formatted) : undefined,
    };
  }

  if (out.request) {
    out.request = {
      method: out.request.method,
      url: out.request.url ? scrubUrl(out.request.url) : undefined,
    };
  }

  if (out.exception?.values) {
    out.exception = {
      values: out.exception.values.map((v) => ({ ...v, value: v.value ? scrubText(v.value) : v.value })),
    };
  }

  const crumbs = scrubBreadcrumbs(out.breadcrumbs);
  if (crumbs) out.breadcrumbs = crumbs;
  else delete out.breadcrumbs;

  if (out.extra) out.extra = redact(out.extra);
  if (out.contexts) {
    // Runtime, OS and trace contexts are safe; anything else is redacted like a log line.
    const contexts: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(out.contexts)) {
      contexts[key] = [
        "runtime",
        "os",
        "trace",
        "app",
        "device",
        "browser",
        "culture",
        "cloud_resource",
        "nextjs",
      ].includes(key)
        ? value
        : redact({ value }).value;
    }
    out.contexts = contexts;
  }
  if (out.tags) out.tags = redact(out.tags);
  if (out.transaction) out.transaction = scrubUrl(out.transaction);
  if (out.spans) {
    out.spans = out.spans.map((s) => ({
      ...s,
      description: s.description ? scrubUrl(s.description) : s.description,
      data: s.data ? redact(s.data) : s.data,
    }));
  }
  return out;
}
