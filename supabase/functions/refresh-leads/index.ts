// refresh-leads (task T38, D-066). Triggered by Supabase Cron once a day.
// Reads the signal feeds listed in LEAD_FEEDS_ENABLED ("yc,hn,news,producthunt"; empty means none) and saves
// their dated, linked signals as company leads. A feed whose recorded terms do not allow Doorstep's use never
// runs, even when listed (news sites and Product Hunt today, see src/lib/leads/feeds). News sites are chosen
// in LEAD_NEWS_SITES; Product Hunt also needs PRODUCT_HUNT_TOKEN. Users get the leads matched in their next
// job search run. The code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { doorstepUserAgent } from "../_shared/jobs/http.ts";
import { buildLeadFeeds, parseList } from "../_shared/jobs/leads-feed-catalog.ts";
import { refreshLeads } from "../_shared/jobs/leads-ingest.ts";
import { createSupabaseLeadIngestStore } from "../_shared/jobs/leads-ingest-store.ts";

serveReported("refresh-leads", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const http = { userAgent: doorstepUserAgent(Deno.env.get("APP_URL") || "https://doorstep.app") };
  const { feeds, skipped } = buildLeadFeeds({
    enabled: parseList(Deno.env.get("LEAD_FEEDS_ENABLED")),
    newsSites: parseList(Deno.env.get("LEAD_NEWS_SITES")),
    productHuntToken: Deno.env.get("PRODUCT_HUNT_TOKEN") ?? null,
    http,
  });
  if (feeds.length === 0) return json({ status: "disabled", skipped });

  try {
    const summary = await refreshLeads({ feeds, store: createSupabaseLeadIngestStore(adminClient()) });
    // Users' own target companies (T40) with a new recent signal join their leads.
    const resolved = await adminClient().rpc("resolve_target_companies", { p_user_id: null });
    const targetsUpdated = resolved.error ? null : Number(resolved.data) || 0;
    // Counts and short codes only: no company names, links or response bodies in logs.
    console.log(JSON.stringify({ event: "leads.refresh.done", skipped, targetsUpdated, ...summary }));
    return json({ status: "ok", skipped, ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "leads.refresh.failed",
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    await report.capture("leads.refresh.failed", error);
    return json({ error: "refresh_failed" }, 500);
  }
});
