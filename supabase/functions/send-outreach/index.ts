// send-outreach (task T22, Architecture.md 5.7, rules.md section 9). Triggered by Supabase Cron every 5 minutes.
// Claims due approved emails (the database re-checks approval, recipient, Gmail connection, plan, daily cap,
// spacing and the monthly limit, and moves each approved -> sending), sends each once from the user's own
// Gmail with the opt-out footer, and records sent or failed. An unknown outcome is never retried.
// The shared code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { createGmailSender } from "../_shared/jobs/gmail-send.ts";
import { runSends } from "../_shared/jobs/outreach-send.ts";
import { createSupabaseSendStore } from "../_shared/jobs/outreach-send-store.ts";

serveReported("send-outreach", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  const encryptionKey = Deno.env.get("TOKEN_ENCRYPTION_KEY");
  const appUrl = Deno.env.get("APP_URL");
  // Without these nothing is claimed: approved emails wait until the secrets are set.
  if (!clientId || !clientSecret || !encryptionKey || !appUrl) {
    return json({
      status: "disabled",
      reason: "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY and APP_URL must be set",
    });
  }

  try {
    const summary = await runSends({
      store: createSupabaseSendStore(adminClient()),
      sender: createGmailSender({ clientId, clientSecret, encryptionKey }),
      appUrl,
    });
    // Counts and reason codes only: no ids, addresses or email text in logs.
    console.log(JSON.stringify({ event: "outreach.send.batch", ...summary }));
    return json({ status: "ok", ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "outreach.send.failed",
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    await report.capture("outreach.send.failed", error);
    return json({ error: "send_failed" }, 500);
  }
});
