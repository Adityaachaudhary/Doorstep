// sync-jobs (T13). SCAFFOLD ONLY: it authenticates the cron call and returns without touching any data.
// Planned behaviour: crawl enabled sources, normalize, dedupe, upsert jobs, write job_sync_runs. Failure of one source must not stop the others.
// See docs/Architecture.md sections 5 and 9, and docs/Task.md task T13.
import { assertCronSecret, json } from "../_shared/auth.ts";

Deno.serve((req) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  return json({ status: "not_implemented", function: "sync-jobs", task: "T13" });
});
