// GENERATED from src/lib/observability/alerts.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Alerts for failed background work (task T32, D-054). The `ops-alerts` Edge Function runs this every 15
 * minutes: it reads the failures since the last check from `ops_alert_summary()` and posts one short message
 * to ALERT_WEBHOOK_URL (Slack or Discord incoming webhook). The window moves forward only after the post
 * succeeds, so a failed post is retried next time and nothing is reported twice.
 * Messages carry job names, reason codes and counts only: no ids, names, addresses or text.
 * Runtime-neutral (Deno and Node).
 */

export interface FailureCount {
  /** Which background job: sync-jobs, run-job-search, lookup-contacts, prepare-application, send-outreach, cron. */
  kind: string;
  /** Reason code from the database (error_code, failure_reason, source id or HTTP status). */
  code: string;
  count: number;
}

export interface AlertSummary {
  windowStart: string;
  windowEnd: string;
  failures: FailureCount[];
}

export interface AlertStore {
  summary(): Promise<AlertSummary>;
  markChecked(until: string): Promise<void>;
}

export type AlertResult =
  | { status: "disabled"; reason: string }
  | { status: "quiet"; windowEnd: string }
  | { status: "sent"; failures: number; windowEnd: string }
  | { status: "post_failed"; failures: number; httpStatus: number | null };

/** Codes come from the database; keep only a safe short token so no free text can reach the channel. */
export function safeCode(value: unknown): string {
  const text = String(value ?? "unknown")
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]/g, "_")
    .slice(0, 48);
  return text || "unknown";
}

function hhmm(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "?" : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** One plain-text message, grouped by job. Returns null when there is nothing to report. */
export function buildAlertText(summary: AlertSummary, appName = "Doorstep"): string | null {
  const failures = summary.failures.filter((f) => f.count > 0);
  if (failures.length === 0) return null;
  const total = failures.reduce((n, f) => n + f.count, 0);
  const byKind = new Map<string, FailureCount[]>();
  for (const f of failures) {
    const kind = safeCode(f.kind);
    byKind.set(kind, [...(byKind.get(kind) ?? []), f]);
  }
  const lines = [...byKind.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, list]) => {
      const parts = list
        .sort((a, b) => b.count - a.count)
        .map((f) => `${safeCode(f.code)} x${Math.max(0, Math.floor(f.count))}`);
      return `- ${kind}: ${parts.join(", ")}`;
    });
  return [
    `${appName}: ${total} background ${total === 1 ? "failure" : "failures"} between ${hhmm(summary.windowStart)} and ${hhmm(summary.windowEnd)}.`,
    ...lines,
    "Details: Supabase logs and Sentry.",
  ].join("\n");
}

/** Only https webhooks; anything else is treated as not set. */
export function validWebhookUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export async function runOpsAlerts(input: {
  store: AlertStore;
  webhookUrl: string | undefined | null;
  fetch?: typeof fetch;
  appName?: string;
}): Promise<AlertResult> {
  const url = validWebhookUrl(input.webhookUrl);
  // Without a webhook the window does not move: once it is set, the last day of failures is reported.
  if (!url) return { status: "disabled", reason: "ALERT_WEBHOOK_URL is not set to an https URL" };

  const summary = await input.store.summary();
  const text = buildAlertText(summary, input.appName);
  if (!text) {
    await input.store.markChecked(summary.windowEnd);
    return { status: "quiet", windowEnd: summary.windowEnd };
  }

  const failures = summary.failures.reduce((n, f) => n + f.count, 0);
  let httpStatus: number | null = null;
  try {
    const response = await (input.fetch ?? globalThis.fetch)(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Slack reads `text`, Discord reads `content`; each ignores the other.
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(10_000),
    });
    httpStatus = response.status;
    if (!response.ok) return { status: "post_failed", failures, httpStatus };
  } catch {
    return { status: "post_failed", failures, httpStatus };
  }
  await input.store.markChecked(summary.windowEnd);
  return { status: "sent", failures, windowEnd: summary.windowEnd };
}

/** The database side, through the service-role client (migration 0024). */
export function createSupabaseAlertStore(client: {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}): AlertStore {
  return {
    async summary() {
      const { data, error } = await client.rpc("ops_alert_summary", {});
      if (error) throw new Error(`ops_alert_summary failed: ${error.code ?? "unknown"}`);
      const raw = (data ?? {}) as { window_start?: string; window_end?: string; rows?: unknown };
      const rows = Array.isArray(raw.rows) ? raw.rows : [];
      return {
        windowStart: String(raw.window_start ?? ""),
        windowEnd: String(raw.window_end ?? new Date().toISOString()),
        failures: rows.map((r) => {
          const row = r as { kind?: unknown; code?: unknown; count?: unknown };
          return { kind: safeCode(row.kind), code: safeCode(row.code), count: Number(row.count) || 0 };
        }),
      };
    },
    async markChecked(until) {
      const { error } = await client.rpc("ops_alert_mark_checked", { p_until: until });
      if (error) throw new Error(`ops_alert_mark_checked failed: ${error.code ?? "unknown"}`);
    },
  };
}
