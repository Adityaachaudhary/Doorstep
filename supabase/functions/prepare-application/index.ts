// prepare-application (T18). SCAFFOLD ONLY: it authenticates the cron call and returns without touching any data.
// Planned behaviour: claim_preparing_applications(), tailor resume and write cover letter with the LLM using only user facts, validate facts into ai_flags, set status ready_for_review and notify.
// See docs/Architecture.md sections 5 and 9, and docs/Task.md task T18.
import { assertCronSecret, json } from "../_shared/auth.ts";

Deno.serve((req) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  return json({ status: "not_implemented", function: "prepare-application", task: "T18" });
});
