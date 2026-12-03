// run-job-search (T14). SCAFFOLD ONLY: it authenticates the cron call and returns without touching any data.
// Planned behaviour: call recover_stuck_work(), claim_queued_search_runs(), build queries from candidate_profiles.search_profile, query sources, score, upsert job_matches, mark the run completed, notify the user.
// See docs/Architecture.md sections 5 and 9, and docs/Task.md task T14.
import { assertCronSecret, json } from "../_shared/auth.ts";

Deno.serve((req) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  return json({ status: "not_implemented", function: "run-job-search", task: "T14" });
});
