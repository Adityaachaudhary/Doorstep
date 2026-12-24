// send-digest (task T42). Triggered by Supabase Cron once a day.
// Emails each user whose digest is on the jobs matched since their last digest, with an unsubscribe link and
// a one-click List-Unsubscribe header. This is Doorstep's own email to its users, never outreach: outreach
// always goes from the user's Gmail after their approval.
// Off until a transactional email provider is approved (D-069): with no DIGEST_EMAIL_PROVIDER, RESEND_API_KEY
// and DIGEST_FROM it claims nothing and sends nothing.
// The shared code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { mailerFromEnv } from "../_shared/jobs/digest-mailer.ts";
import { runDigests } from "../_shared/jobs/digest-run.ts";
import { createSupabaseDigestStore } from "../_shared/jobs/digest-store.ts";

serveReported("send-digest", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const appUrl = Deno.env.get("APP_URL");
  const mailer = mailerFromEnv((name) => Deno.env.get(name));
  if (!mailer || !appUrl) {
    console.log(JSON.stringify({ event: "digest.off", provider: Boolean(mailer), appUrl: Boolean(appUrl) }));
    return json({ status: "off" });
  }

  try {
    const summary = await runDigests({ store: createSupabaseDigestStore(adminClient()), mailer, appUrl });
    // Counts and codes only: no addresses, names or job titles in logs.
    console.log(JSON.stringify({ event: "digest.batch", provider: mailer.provider, ...summary }));
    return json({ status: "ok", ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({ event: "digest.failed", name: error instanceof Error ? error.name : "unknown" }),
    );
    await report.capture("digest.failed", error);
    return json({ error: "digest_failed" }, 500);
  }
});
