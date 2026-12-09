# Edge Functions (scaffold)

These functions run on Supabase (Deno) and are triggered by Supabase Cron. In this scaffold they only check the
`x-cron-secret` header and return `not_implemented`; each is built in the task named in its file.

Rules (docs/rules.md): service-role only, validate inputs, idempotent, claim rows with the `claim_*` SQL functions,
process small batches, log a summary without personal data.

Deploy: `supabase functions deploy <name>` and set secrets with `supabase secrets set CRON_SECRET=... GROQ_API_KEY=...`.
Schedules: see `supabase/cron.example.sql`.

Shared TypeScript from `src/` cannot be imported with the `@/` alias in Deno. `_shared/jobs/` is GENERATED from
`src/` by `node scripts/build-edge-shared.mjs` (never edit it by hand; a unit test fails when it is stale). Add a
source file to the generator's list when an Edge Function needs it.

`sync-jobs` (T13) is built: secrets `CRON_SECRET`, `JOB_SOURCES_ENABLED`, `APP_URL`, optional `ADZUNA_*`; deploy with
`supabase functions deploy sync-jobs --no-verify-jwt` (it checks `x-cron-secret` itself).
