// ops-alerts (task T32, D-054). Triggered by Supabase Cron every 15 minutes. Reads failed background work since
// the last check (ops_alert_summary, migration 0024) and posts one message to ALERT_WEBHOOK_URL. The window
// moves forward only after a successful post. Messages carry job names, reason codes and counts only.
// The shared code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { createSupabaseAlertStore, runOpsAlerts } from "../_shared/jobs/observability-alerts.ts";

serveReported("ops-alerts", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const result = await runOpsAlerts({
      store: createSupabaseAlertStore(adminClient()),
      webhookUrl: Deno.env.get("ALERT_WEBHOOK_URL"),
    });
    console.log(JSON.stringify({ event: "ops.alerts.run", ...result }));
    if (result.status === "post_failed") {
      // The channel did not take the alert: say so in Sentry, so a broken webhook is not silent.
      await report.capture("ops.alerts.post_failed");
    }
    return json(result);
  } catch (error) {
    console.error(
      JSON.stringify({ event: "ops.alerts.failed", name: error instanceof Error ? error.name : "unknown" }),
    );
    await report.capture("ops.alerts.failed", error);
    return json({ error: "alerts_failed" }, 500);
  }
});
