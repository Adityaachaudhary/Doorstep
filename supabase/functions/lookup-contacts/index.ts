// lookup-contacts (task T15, Architecture.md 5.5 and 9). Triggered by Supabase Cron every minute.
// Refreshes lookups older than the TTL, routes jobs whose answer is known, moves jobs pending too long to
// Apply directly, then looks up a few companies of matched jobs within the global daily cap and sets
// jobs.route: 'outreach' with a valid contact, 'direct_apply' otherwise.
// The contacts code in _shared/jobs is generated from src/lib/contacts by scripts/build-edge-shared.mjs.
import { assertCronSecret, json } from "../_shared/auth.ts";
import { serveReported } from "../_shared/report.ts";
import { adminClient } from "../_shared/supabase.ts";
import { chooseEmailFinder } from "../_shared/jobs/contacts-catalog.ts";
import { runContactLookups } from "../_shared/jobs/contacts-lookup.ts";
import { createSupabaseLookupStore } from "../_shared/jobs/contacts-lookup-store.ts";

serveReported("lookup-contacts", async (req, report) => {
  const denied = assertCronSecret(req);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const { finder, reason } = chooseEmailFinder({
    EMAIL_FINDER_PROVIDER: Deno.env.get("EMAIL_FINDER_PROVIDER") ?? "",
    EMAIL_FINDER_API_KEY: Deno.env.get("EMAIL_FINDER_API_KEY") || undefined,
    HUNTER_API_KEY: Deno.env.get("HUNTER_API_KEY") || undefined,
  });

  try {
    const summary = await runContactLookups({ finder, store: createSupabaseLookupStore(adminClient()) });
    // Counts and short codes only: no company names, domains or addresses in logs.
    console.log(JSON.stringify({ event: "contacts.lookup.batch", finderOff: reason ?? null, ...summary }));
    return json({ status: "ok", finderOff: reason ?? null, ...summary });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "contacts.lookup.failed",
        name: error instanceof Error ? error.name : "unknown",
      }),
    );
    await report.capture("contacts.lookup.failed", error);
    return json({ error: "lookup_failed" }, 500);
  }
});
