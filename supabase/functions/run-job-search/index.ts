// run-job-search (task T14, Architecture.md 5.3 and 9). Triggered by Supabase Cron every minute.
// Fails and refunds stuck runs, queues scheduled refreshes, then processes up to 3 queued searches: query
// sources (with a cache of identical queries), score candidate jobs, save job_matches, notify the user.
// The job and matching code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { buildSourceList } from "../_shared/jobs/catalog.ts";
import { doorstepUserAgent } from "../_shared/jobs/http.ts";
import { runSearchBatch } from "../_shared/jobs/run-search.ts";
import { createSupabaseSearchStore } from "../_shared/jobs/search-store.ts";

serveReported("run-job-search", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const warnings: string[] = [];
  // Only query sources (search) are used here; crawl sources fill the shared table through sync-jobs.
  const sources = buildSourceList(
    {
      JOB_SOURCES_ENABLED: Deno.env.get("JOB_SOURCES_ENABLED") ?? "",
      ADZUNA_APP_ID: Deno.env.get("ADZUNA_APP_ID") || undefined,
      ADZUNA_APP_KEY: Deno.env.get("ADZUNA_APP_KEY") || undefined,
      ADZUNA_COUNTRY: Deno.env.get("ADZUNA_COUNTRY") || "in",
    },
    { userAgent: doorstepUserAgent(Deno.env.get("APP_URL") || "https://doorstep.app") },
    { allowMock: false, warn: (event, id) => warnings.push(`${event}: ${id}`) },
  );

  try {
    const summary = await runSearchBatch({ sources, store: createSupabaseSearchStore(adminClient()) });
    // Counts and codes only: no user ids, titles or job text in logs.
    console.log(
      JSON.stringify({
        event: "jobs.search.batch",
        queuedScheduled: summary.queuedScheduled,
        housekeepingFailed: summary.housekeepingFailed,
        runs: summary.runs.map((r) => ({
          status: r.status,
          candidates: r.candidates,
          matchesCreated: r.matchesCreated,
          errorCode: r.errorCode,
        })),
      }),
    );
    return json({ status: "ok", warnings, ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({ event: "jobs.search.failed", name: error instanceof Error ? error.name : "unknown" }),
    );
    await report.capture("jobs.search.failed", error);
    return json({ error: "search_failed" }, 500);
  }
});
