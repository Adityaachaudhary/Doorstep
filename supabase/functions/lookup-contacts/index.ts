// lookup-contacts (T15). SCAFFOLD ONLY: it authenticates the cron call and returns without touching any data.
// Planned behaviour: claim_pending_companies(), call the EmailFinder (daily cap, cached), store contacts, then finalize_company_lookup() and expire_pending_routes().
// See docs/Architecture.md sections 5 and 9, and docs/Task.md task T15.
import { assertCronSecret, json } from "../_shared/auth.ts";

Deno.serve((req) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  return json({ status: "not_implemented", function: "lookup-contacts", task: "T15" });
});
