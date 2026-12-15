// sync-jobs (task T13, Architecture.md 5.3 and 9). Triggered by Supabase Cron every 10 minutes.
// Reads one page (one company board) from every crawl source that is due, upserts the jobs, retires jobs
// that a fully read board no longer lists, expires jobs nobody has returned for 30 days, and logs each
// sweep in job_sync_runs. One failing source never stops the others (see _shared/jobs/sync.ts).
// The job code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { buildSourceList } from "../_shared/jobs/catalog.ts";
import { JOB_SYNC } from "../_shared/jobs/constants.ts";
import { doorstepUserAgent } from "../_shared/jobs/http.ts";
import { runSync } from "../_shared/jobs/sync.ts";
import { type BoardLists, loadBoardLists } from "../_shared/jobs/companies-registry-store.ts";
import { createSupabaseSyncStore } from "../_shared/jobs/sync-store.ts";

serveReported("sync-jobs", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const warnings: string[] = [];
  // Company boards come from the registry (T35); without it the sources use config/job-boards.ts.
  let boards: BoardLists | undefined;
  try {
    boards = await loadBoardLists(adminClient());
  } catch (error) {
    warnings.push(`boards.registry_unavailable: ${(error as { code?: string }).code ?? "unknown"}`);
  }
  const sources = buildSourceList(
    {
      JOB_SOURCES_ENABLED: Deno.env.get("JOB_SOURCES_ENABLED") ?? "",
      ADZUNA_APP_ID: Deno.env.get("ADZUNA_APP_ID") || undefined,
      ADZUNA_APP_KEY: Deno.env.get("ADZUNA_APP_KEY") || undefined,
      ADZUNA_COUNTRY: Deno.env.get("ADZUNA_COUNTRY") || "in",
    },
    { userAgent: doorstepUserAgent(Deno.env.get("APP_URL") || "https://doorstep.app") },
    // The fixture source would write fake jobs into the shared table, so the sync never runs it.
    { allowMock: false, boards, warn: (event, id) => warnings.push(`${event}: ${id}`) },
  );
  if (!sources.some((s) => s.crawl)) return json({ status: "no_sources", warnings });

  try {
    const store = createSupabaseSyncStore(adminClient(), JOB_SYNC);
    const summary = await runSync({ sources, store });
    // Counts only: no job text, no database messages.
    console.log(
      JSON.stringify({
        event: "jobs.sync.done",
        expired: summary.expired,
        sources: summary.sources.map((s) => ({
          source: s.source,
          status: s.status,
          fetched: s.fetched,
          inserted: s.inserted,
          updated: s.updated,
          skipped: s.skipped,
          deactivated: s.deactivated,
          errors: s.errors,
          sweepDone: s.sweepDone,
        })),
      }),
    );
    return json({ status: "ok", warnings, ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({ event: "jobs.sync.failed", name: error instanceof Error ? error.name : "unknown" }),
    );
    await report.capture("jobs.sync.failed", error);
    return json({ error: "sync_failed" }, 500);
  }
});
