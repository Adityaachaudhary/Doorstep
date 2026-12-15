// prepare-application (task T18, Architecture.md 5.6 and 9). Triggered by Supabase Cron every minute.
// Claims up to 2 applications in 'preparing', tailors the resume and writes the cover letter with Groq using
// only the user's resume and the job, flags facts not found in the resume, and moves each row to
// ready_for_review (or failed, refunded). Doorstep never submits anything to an employer.
// The shared code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { ChatCompletionProvider } from "../_shared/jobs/chat-provider.ts";
import { groqFetchCompletion } from "../_shared/jobs/groq-http.ts";
import { runPreparations } from "../_shared/jobs/applications-prepare.ts";
import { createSupabasePreparationStore } from "../_shared/jobs/applications-prepare-store.ts";

serveReported("prepare-application", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const apiKey = Deno.env.get("GROQ_API_KEY");
  const model = Deno.env.get("GROQ_MODEL");
  // Without AI nothing is claimed: rows wait in 'preparing' until the secrets are set.
  if (!apiKey || !model)
    return json({ status: "disabled", reason: "GROQ_API_KEY and GROQ_MODEL are not set" });

  try {
    const llm = new ChatCompletionProvider({ model, create: groqFetchCompletion(apiKey) });
    const summary = await runPreparations({ llm, store: createSupabasePreparationStore(adminClient()) });
    // Counts and reason codes only: no ids, names, resume or letter text in logs.
    console.log(JSON.stringify({ event: "applications.prepare.batch", ...summary }));
    return json({ status: "ok", ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "applications.prepare.failed",
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    await report.capture("applications.prepare.failed", error);
    return json({ error: "prepare_failed" }, 500);
  }
});
