# Edge Functions (scaffold)

These functions run on Supabase (Deno) and are triggered by Supabase Cron. In this scaffold they only check the
`x-cron-secret` header and return `not_implemented`; each is built in the task named in its file.

Rules (docs/rules.md): service-role only, validate inputs, idempotent, claim rows with the `claim_*` SQL functions,
process small batches, log a summary without personal data.

Deploy: `supabase functions deploy <name>` and set secrets with `supabase secrets set CRON_SECRET=... GROQ_API_KEY=...`.
Schedules: see `supabase/cron.example.sql`.

Shared TypeScript from `src/` cannot be imported with the `@/` alias in Deno. Copy runtime-neutral logic
(for example scoring) into a shared module here and note it in docs/Memory.md.
