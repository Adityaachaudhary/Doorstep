// schedule-followups (task T39). Triggered by Supabase Cron every 15 minutes.
// Finds sent first emails whose next follow-up is due (4 and 8 days after the first email, no reply or
// bounce marked, follow-ups on in Settings), writes each follow-up as a DRAFT and tells the user
// "Follow-up ready". Nothing is sent here: the user approves every follow-up, then send-outreach sends it.
// With GROQ_API_KEY and GROQ_MODEL the text is written by the model and checked; without them, or when the
// model's text adds anything new, a fixed short note is used.
// The shared code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { ChatCompletionProvider } from "../_shared/jobs/chat-provider.ts";
import { groqFetchCompletion } from "../_shared/jobs/groq-http.ts";
import { runFollowups } from "../_shared/jobs/outreach-followup.ts";
import { createSupabaseFollowupStore } from "../_shared/jobs/outreach-followup-store.ts";

serveReported("schedule-followups", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const apiKey = Deno.env.get("GROQ_API_KEY");
  const model = Deno.env.get("GROQ_MODEL");
  const llm =
    apiKey && model ? new ChatCompletionProvider({ model, create: groqFetchCompletion(apiKey) }) : null;

  try {
    const summary = await runFollowups({ llm, store: createSupabaseFollowupStore(adminClient()) });
    // Counts and codes only: no ids, names or email text in logs.
    console.log(JSON.stringify({ event: "outreach.followups.batch", ai: Boolean(llm), ...summary }));
    return json({ status: "ok", ai: Boolean(llm), ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "outreach.followups.failed",
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    await report.capture("outreach.followups.failed", error);
    return json({ error: "followups_failed" }, 500);
  }
});
