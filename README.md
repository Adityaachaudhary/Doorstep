# Doorstep

Doorstep finds jobs for a job seeker from their profile, resume and LinkedIn information. Each job lands in one of two
categories: **Outreach** (a verified contact exists, so the AI drafts an email, the user approves it, and it sends from the
user's own Gmail) or **Apply directly** (no contact, so the AI tailors the resume and writes a cover letter, and the user
reviews once and applies on the employer's site). One dashboard tracks both.

This repository is the **V1 scaffold**. Read `docs/` first: `PRD.md`, `appflow.md`, `Architecture.md`, `DATABASE.md`,
`rules.md`, `design.md`, `Task.md`, `ImplementationPlan.md`, `Memory.md`. Work one task at a time from `docs/Task.md`.
There is one role (the user): no admin, no operator, no human in the loop.

## What is in the scaffold

| Area                                                                                                                                                      | State                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Next.js 16 app (TypeScript strict, Tailwind 4, pnpm), design tokens, light and dark themes                                                                | Built                                                                  |
| UI primitives and a dev preview at `/dev/ui` (development only)                                                                                           | Built                                                                  |
| Database schema, RLS, privileges, service-role functions, feed view, seed data (`supabase/`)                                                              | Built and tested with `scripts/test-migrations.py`                     |
| Auth (email, Google), route protection, app shell, onboarding step 1, dashboard, jobs feed with filters, job detail, opt-out page                         | Built, needs a real Supabase project to run end to end                 |
| Pure logic with unit tests: scoring, search profile, categorization, filters, token encryption, MIME, limits, LLM validation                              | Built (57 tests)                                                       |
| Adapters behind interfaces: Groq LLM, mock job source, mock email finder, LinkedIn provider (disabled), Gmail OAuth and send helpers                      | Built, not run against live services                                   |
| Resume upload and parsing, LinkedIn import, ATS check, job search pipeline, tailoring, review screen, Gmail connect, drafting, sending, billing, settings | Stubs with task ids (see `docs/Task.md`)                               |
| Edge Functions (`supabase/functions`)                                                                                                                     | Stubs that authenticate and return `not_implemented`                   |
| Scraper worker (`worker/`)                                                                                                                                | Empty and gated: do not build without the approval in `docs/Memory.md` |

## Run it

Requirements: Node 22+, pnpm (`corepack enable`), a Supabase project (or the Supabase CLI for local development).

```bash
pnpm install
cp .env.example .env.local        # set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY at minimum
pnpm dev                           # http://localhost:3000
```

Without Supabase variables the public pages work and app pages show a setup notice.

### Database

```bash
supabase start                     # local stack (needs Docker)
supabase db reset                  # applies supabase/migrations/*.sql and supabase/seed.sql
pnpm db:types                      # optional: generate types into src/types/database.ts
```

Seed data contains 12 mock jobs, companies and contacts (reserved `.example` domains, so nothing reaches a real person).
After you sign up locally, give yourself a feed:

```sql
select public.seed_dev_matches('<your user id from auth.users>');
```

For a hosted project, run the files in `supabase/migrations` in order from the SQL editor (or `supabase db push`).
In Supabase Auth settings set the site URL to your app URL and add `<app url>/auth/callback` as a redirect URL. Enable
the Google provider if you want Google sign-in.

### Checks

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
python3 -m venv .venv && . .venv/bin/activate && pip install pgserver psycopg2-binary && python scripts/test-migrations.py
```

`pnpm build` downloads the Google font at build time, so it needs internet access.

## Environment variables

See `.env.example`. Secrets stay in `.env.local` (never committed). Rules: `docs/rules.md` sections 5 and 10.

## Working with AI tools

`CLAUDE.md` and `.github/copilot-instructions.md` tell Claude and Copilot to read the docs first. Use the prompt in
`docs/ImplementationPlan.md` section 9 and give one task at a time. Update `docs/Task.md` and `docs/Memory.md` when a task
is done.
