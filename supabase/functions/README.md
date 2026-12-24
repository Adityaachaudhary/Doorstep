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

`run-job-search` (T14) is built: secrets `CRON_SECRET`, `JOB_SOURCES_ENABLED`, `APP_URL`, optional `ADZUNA_*`; deploy
with `--no-verify-jwt`.

`lookup-contacts` (T15) is built: secrets `CRON_SECRET`, `EMAIL_FINDER_PROVIDER` (`mock` for development: every
address is on the reserved `.example` domain; `none` or unset turns lookups off and jobs reach Apply directly after
the pending timeout; `hunter` in production with `HUNTER_API_KEY`, T36); deploy with `--no-verify-jwt`.

`prepare-application` (T18) is built: secrets `CRON_SECRET`, `GROQ_API_KEY`, `GROQ_MODEL` (without the Groq
secrets it returns `disabled` and leaves applications in `preparing`); deploy with `--no-verify-jwt`. It prepares 2
applications per call, so schedule it every minute.

Error tracking (T32): set `SENTRY_DSN` (and optionally `SENTRY_ENVIRONMENT`) as function secrets; every function
then reports failures to Sentry as error type and event name only (`_shared/report.ts`). Without it nothing is sent.

`ops-alerts` (T32) is built: secrets `CRON_SECRET`, `ALERT_WEBHOOK_URL` (an https Slack or Discord incoming webhook;
without it the function returns `disabled` and keeps the window), optional `SENTRY_DSN`; deploy with
`--no-verify-jwt` and schedule every 15 minutes. Needs migration 0024.

`refresh-company-boards` (T35) is built: secrets `CRON_SECRET`, `APP_URL`, optional `SENTRY_DSN`; deploy with
`--no-verify-jwt`. Schedule it every 5 minutes, plus once a day with the body `{"task":"import-yc"}` (see
`supabase/cron.example.sql`). Needs migration 0025; redeploy `sync-jobs` too, which now reads its company boards
from the registry and falls back to `src/config/job-boards.ts` when it cannot.

`schedule-followups` (T39) is built: secrets `CRON_SECRET`, optional `GROQ_API_KEY` and `GROQ_MODEL` (without them
the follow-up is a fixed short note), optional `SENTRY_DSN`; deploy with `--no-verify-jwt` and schedule every 15
minutes. It only writes drafts; `send-outreach` sends them after the user approves. Needs migration 0028, and
`send-outreach` must be redeployed with it (the send claim returns thread headers now).

Company leads (T37) need migration 0029, then a redeploy of `run-job-search` (it matches leads in every run) and
`lookup-contacts` (its claim now includes companies with a recent lead).

`send-digest` (T42) needs migration 0033. It sends nothing until the founder approves a transactional email
provider: secrets `CRON_SECRET`, `APP_URL`, `DIGEST_EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `DIGEST_FROM`
(for example `Doorstep <digest@your-domain>`, on a domain with SPF, DKIM and DMARC set up), optional
`SENTRY_DSN`; deploy with `--no-verify-jwt` and schedule once a day (see `cron.example.sql`). Without them it
answers `off` and claims nobody, so nobody's digest is marked sent.

The resume attachment (T41) needs migration 0032; then redeploy `send-outreach` (it reads the stored PDF from the
`documents` bucket and sends multipart/mixed). Until it is redeployed, emails marked to carry the resume are sent
without it by the old function.

Target companies (T40) need migration 0031; then redeploy `refresh-company-boards`, `refresh-leads` (both bring
the users' pasted companies up to date after each call) and `run-job-search` (it adds jobs from those companies).

`refresh-leads` (T38) is built: secrets `CRON_SECRET`, `APP_URL`, `LEAD_FEEDS_ENABLED` (for example `yc,hn`; empty
means nothing runs), optional `LEAD_NEWS_SITES`, `PRODUCT_HUNT_TOKEN` and `SENTRY_DSN`; deploy with
`--no-verify-jwt` and schedule once a day. Needs migrations 0029 and 0030. A feed whose recorded terms do not allow
Doorstep's use never runs even when listed: today that is the news sites (Inc42, Entrackr) and Product Hunt, which
need written permission first (see `src/lib/leads/feeds` and `docs/Memory.md`).
