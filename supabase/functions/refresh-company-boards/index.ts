// refresh-company-boards (task T35, D-060). Triggered by Supabase Cron every 5 minutes, and once a day
// with the body {"task":"import-yc"}. A normal call adds employers seen in aggregator jobs as candidates,
// checks a few candidates for a public ATS board (Greenhouse, Lever, Ashby, Workable, SmartRecruiters)
// and re-checks a few known boards, pausing boards that stop answering. The import adds YC companies that
// are hiring (yc-oss). The code in _shared/jobs is generated from src/ by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { doorstepUserAgent } from "../_shared/jobs/http.ts";
import { importYcCandidates, refreshCompanyBoards } from "../_shared/jobs/companies-registry.ts";
import { createSupabaseRegistryStore } from "../_shared/jobs/companies-registry-store.ts";

serveReported("refresh-company-boards", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let task = "refresh";
  try {
    const body = (await req.json()) as { task?: unknown };
    if (body && body.task === "import-yc") task = "import-yc";
  } catch {
    // An empty body means a normal refresh.
  }

  const http = { userAgent: doorstepUserAgent(Deno.env.get("APP_URL") || "https://doorstep.app") };
  try {
    const store = createSupabaseRegistryStore(adminClient());
    const summary =
      task === "import-yc"
        ? await importYcCandidates({ store, http })
        : await refreshCompanyBoards({ store, http });
    // Users' own target companies (T40) pick up boards found in this call.
    const resolved = await adminClient().rpc("resolve_target_companies", { p_user_id: null });
    const targetsUpdated = resolved.error ? null : Number(resolved.data) || 0;
    // Counts and short codes only: no company names, domains or response bodies in logs.
    console.log(JSON.stringify({ event: "companies.refresh.done", targetsUpdated, ...summary }));
    return json({ status: "ok", ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "companies.refresh.failed",
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    await report.capture("companies.refresh.failed", error);
    return json({ error: "refresh_failed" }, 500);
  }
});
