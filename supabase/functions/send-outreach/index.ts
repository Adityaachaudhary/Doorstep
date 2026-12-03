// send-outreach (T22). SCAFFOLD ONLY: it authenticates the cron call and returns without touching any data.
// Planned behaviour: claim_due_outreach(), re-check approval, suppression, caps and Gmail connection, build MIME with opt-out footer, send once, store ids. Never auto-retry an unknown outcome.
// See docs/Architecture.md sections 5 and 9, and docs/Task.md task T22.
import { assertCronSecret, json } from "../_shared/auth.ts";

Deno.serve((req) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  return json({ status: "not_implemented", function: "send-outreach", task: "T22" });
});
