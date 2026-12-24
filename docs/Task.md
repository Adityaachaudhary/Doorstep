# Doorstep: Task List

- Status: v0.2 (2026-11-28). Replaces v0.1.
- How to use: give an AI tool ONE task at a time (see the prompt in `ImplementationPlan.md`, Section 9). Do not start a task until its dependencies are ticked.
- Each task lists: goal, depends on, docs to follow, deliverables, acceptance criteria, and out of scope.
- Tick `[x]` when done and add a line to `Memory.md`.
- There is one role (user). No task builds an admin or operator feature.
- Sizes (rough): S = up to half a day, M = 1 to 2 days, L = 3 to 5 days.

---

## Scaffold status (2026-11-29)

The V1 scaffold was generated from these docs. States: **Done** (acceptance met and checked), **Built** (code exists and compiles, needs a real Supabase project or visual check before ticking), **Stub** (typed placeholder that names its task), **Not started**.

| Task | State | Notes |
|---|---|---|
| T00 | Done | Dev server, build, lint, typecheck and unit tests pass |
| T01 | Done | Contrast check done 2026-12-03; six token values adjusted (see `Memory.md` section 8) |
| T02 | Done | 2026-12-03: added Radio, Drawer, File drop; fixed class merging, badge tone, disabled states; browser-checked in both themes and with the keyboard |
| T03 | Done | Migrations 0001 to 0010, RLS, column privileges, functions, seed. Applied to the hosted Supabase project on 2026-12-04 and checked there with two test users (see `Memory.md`). Types are hand-written in `src/types/domain.ts` |
| T04 | Done | 2026-12-04: checked live against the hosted project (18 checks). Added the set-new-password page, `token_hash` email links (work on any device) and `emailVerified` on the session user. Google sign-in code is ready; the provider is off until the founder adds the Google OAuth client |
| T05 | Done | 2026-12-07: bell lists the latest notifications from the `notifications` table (marking read is T24), mobile nav uses the Drawer primitive, skip link, logo in the top bar below `lg`; checked live at 1280 and 360 px in both themes |
| T06 | Done | 2026-12-07: retry and timeout helpers, budgets in `constants.ts`, `prompts/` building blocks (versioned prompts, untrusted-data blocks, honesty rule), usage logging fixed, 17 new tests. A live call against Groq waits for `GROQ_API_KEY` and `GROQ_MODEL` |
| T07 | Done | 2026-12-07: checked live; onboarding resumes at the next unfinished step; one status function feeds the stepper and the dashboard checklist; tags deduplicated; saved values render before hydration |
| T08 | Done | 2026-12-07: upload with content check, one resume per user (a new upload replaces the old, D-031), list, delete, signed download; cross-user storage access checked live |
| T09 | Done | 2026-12-08: PDF and DOCX text extraction (`unpdf`, `mammoth`), AI structuring with honesty flags (built and unit tested with the mock; live Groq check deferred, D-033), paste path, structured resume editor with confirm. Migration 0011: applications keep a resume copy (D-032) |
| T10 | Done | 2026-12-08: URL input through the gated provider (disabled, explained, falls back), profile PDF, data export (ZIP or CSV, read by code, no AI) and paste; LinkedIn editor; merge with conflict answers (onboarding step 4); `search_profile` saved on confirm and regenerated on every later change. Migration 0012 (`profile_choices`) |
| T11 | Done | 2026-12-09: deterministic ATS score (contact, sections, length, formatting, keywords against target roles or a job from the feed), optional AI suggestions, report under Profile > ATS check, monthly plan limit enforced in the database (migration 0013 `consume_usage`) |
| T12 | Done | 2026-12-09: Greenhouse and Lever public job-board adapters (14 company boards in `src/config/job-boards.ts`), Adzuna search adapter (off until keys are set), shared HTTP helper (timeout, retries on 429 and 5xx, honest user agent), cross-source dedupe, recorded fixtures. Source terms in `Memory.md` (D-035). Schema and RLS were already built in T03 |
| T13 | Done (code) | 2026-12-09: `sync-jobs` Edge Function with resumable sweeps (one board per source per call), migration 0014 (`job_sync_state`, `upsert_jobs`, `claim_sync_source`, `record_sync_page`, `expire_stale_jobs`), shared code generated into `supabase/functions/_shared/jobs`. Checked end to end on a local Postgres with the real boards. Migration 0014 is on the hosted project; function secrets, deploy and Cron wait for the founder (see `Memory.md`) |
| T14 | Done (code) | 2026-12-09: `run-job-search` Edge Function (recover stuck runs, queue scheduled refreshes, claim up to 3 runs, search sources with a query cache, score, save matches, notify), migration 0015, onboarding step 5 progress screen, Refresh on the jobs page with plan limits. Checked end to end on a local Postgres with 3,241 real jobs. Migration 0015 is on the hosted project; function secrets, deploy and Cron wait for the founder (see `Memory.md`) |
| T15 | Done (code) | 2026-12-13: `lookup-contacts` Edge Function (refresh lookups past the TTL, route known jobs, pending timeout, look up 5 companies per call within the daily cap), migration 0016, `src/lib/contacts` (provider catalog, mock on `.example` only, placeholder, output checks, contact picker for drafts). Checked end to end on a local Postgres with real jobs. Migration 0016 is on the hosted project; secrets, deploy and Cron wait for the founder (see `Memory.md`) |
| T16 | Done | 2026-12-14: feed from one database call (`job_feed`, migration 0017) with keyset "Show more", tab counts within the filters, status "Acted on", filters in a drawer on small screens, loading skeleton, Adzuna credit on Adzuna jobs. Migration 0017 is on the hosted project (run by the founder, checked) |
| T17 | Done | 2026-12-14: action per category (Write email with the picked verified contact, Prepare application), View draft or application once acted, plan-limit message with a Billing link, "Why this job matches" from the scoring reasons, plain-text description, Adzuna credit. Buttons call the stub actions until T18 and T21 |
| T18 | Done (code) | 2026-12-14: Prepare application on the job detail counts the use and creates the row; `prepare-application` Edge Function (claim 2 per call, tailor resume and write cover letter in one AI call, merge so only the model's wording is taken and every fact comes from the resume, validate numbers, names and skills into `ai_flags`, fail with a reason code and a refund after 3 attempts), migration 0018, PDFs with `pdf-lib` 1.17.1 stored under `documents/{user}/generated/{application}/`. Migration 0018 is on the hosted project (run by the founder, checked); secrets, deploy and Cron wait for the founder (see `Memory.md`) |
| T19 | Done (code) | 2026-12-14: applications list with status filters and counts; review screen with tailored resume, cover letter and job description side by side, "Changed by AI" markers with the original text, checks to edit away or dismiss (approval refused in the database while one is open, migration 0019), write a section again (counts one tailored application), approve (PDFs generated), download via 60-second links, Open job site, Mark as applied, cancel, try again. Migration 0019 is on the hosted project (checked) |
| T20 | Done (code) | 2026-12-14: Connect Gmail in Settings (`/api/gmail/connect` with state and PKCE in an httpOnly cookie, only `gmail.send` + `openid email`), callback stores the AES-256-GCM encrypted refresh token with the service role and refuses a consent without the send permission, disconnect revokes at Google and deletes the row, privacy page states Limited Use. No migration (the token column was already hidden from users in 0007). Google Cloud setup and verification wait for the founder (checklist in `Memory.md`) |
| T21 | Done (code) | 2026-12-14: Write email on an Outreach job (best valid contact, one draft counted, AI draft under 150 words, honesty notes), draft editor (To with Verified badge, From the connected Gmail, subject, body, word count, fixed opt-out line, Approve and schedule or Connect Gmail, Save draft, Skip, "Will send on" with Edit before sending and Cancel), outreach list with status filters. Migration 0020 (one open email per job, `create_outreach_draft`, `unapprove_outreach`, `skip_outreach`, approval needs an active Gmail connection). Migration 0020 run on the hosted project through the Supabase MCP and checked |
| T22 | Done (code) | 2026-12-14: `send-outreach` Edge Function (Cron every 5 minutes): the database claim re-checks approval, recipient status, both do-not-contact lists, Gmail connection, plan, daily cap, spacing and the monthly limit, then moves approved to sending (compare-and-set, per-user lock, one email per user per call); the email is built with the fixed opt-out footer and link and sent once from the user's Gmail; sent, failed (with a reason and a refund when nothing was sent) or released for a temporary refusal; an unknown outcome (timeout, network, Gmail server error, stuck in sending) is failed and never sent again. Notifications for sent and failed. Failed emails can be retried by the user (back to draft). Migration 0021 run on the hosted project through the Supabase MCP and checked; secrets, deploy and Cron wait for the founder |
| T23 | Done (code) | 2026-12-14: public `/optout/[token]` page (same for every token, no-referrer, not indexed; opening it changes nothing) and a plain form POST to `/api/optout` (works without JavaScript, rate limited per network address) that calls `confirm_optout` with the service role: global suppression, token marked used, drafts and approved emails to that address from any user cancelled with a notification; repeat use is safe. A trigger refuses approved or sending for a suppressed address by any path; Write email skips opted-out contacts. Migration 0022 run on the hosted project through the Supabase MCP and checked |
| T24 | Done (code) | 2026-12-14: dashboard counts are exact database counts per status (each links to its filtered list); a section with nothing in it shows an empty state that leads to its jobs; latest changed items link to their pages; Recent activity built from the item timestamps (no replies, delivery or proof); onboarding checklist kept; the bell shows the exact unread count and marks notifications read when opened. No migration |
| T25 | Done (code) | 2026-12-14: Checkout (subscription mode) and Customer Portal from the billing page; webhook route verifies the signature on the raw body, fetches the subscription again from Stripe and applies it in one transaction with the event id (replays are harmless, an older subscription ending cannot undo a newer one); `profiles.plan` is the paid plan only while active or trialing; past due restricts to Free limits with a banner and notification, nothing deleted; billing page with plan, status, usage and plan comparison. Migration 0023. Stripe test mode end to end waits for the founder's keys and prices |
| T26 | Done (code) | 2026-12-14: Settings edits the name, changes the password (current password checked; Google-only accounts are told they have none), downloads a JSON export of every user-owned table with 24-hour links to stored files (no tokens or Stripe ids), and deletes the account after typing "delete my account": Stripe subscription cancelled now without refund (customer deleted; nothing is deleted if Stripe fails), stored files removed, Gmail token revoked at Google, auth user deleted (rows cascade), audit record without personal data. No migration |
| T27 | Done (code) | 2026-12-14: Terms and Privacy rewritten as fuller templates (shared `LegalPage` layout, "Template, pending legal review" label, last updated date, numbered sections with an on-page list) matching what the product does (approval before every email, no submissions or job-site passwords, no guarantees, Limited Use, opt-outs, export and deletion, no refund on deletion, processors, cookies). Sign-up checkbox kept; "Continue with Google" now states that continuing accepts the Terms and Privacy Policy (it skipped the checkbox before). Legal links on the auth pages; marketing footer already had them. Placeholders for the lawyer listed in Memory open question 11. No migration |
| T28 | Done (code) | 2026-12-14: landing hero with a flat excerpt of a real job row (category badge, match, "Write email", draft and status timeline; captioned as a made-up example), the two categories with numbered steps, plan comparison, FAQ; How it works adds both categories and "What Doorstep never does"; pricing reads `config/plans.ts` with "Price to be announced" for unset prices and the not-final note behind `PRICES_FINAL`, plus billing questions; footer with product, legal and contact links (the header hides product links below 640 px). Plan comparison stacks one card per plan below 768 px. Checked at 360 and 1280 px in light and dark: no page overflow. No migration |
| T31 | Done (code) | 2026-12-14: RLS suite in `scripts/test-migrations.py` (every public table has RLS, views are security invoker; a second user reads, changes, deletes and inserts nothing of the first user's in all 14 user-owned tables or Storage; anon reads nothing; shared tables are read-only; service-only tables are hidden; send guards: no setting `sending`, `sent` or `scheduled_for`, no calling the claim, approve or complete functions directly). Per-user rate limits (`RATE_LIMITS`) on drafting, approving, preparing, regenerating, resume upload and read, and LinkedIn import. Logger redaction is recursive; storage errors log their name only; a unit test scans every log call for email text, resume text, addresses and tokens. axe (WCAG 2.2 AA) on every public page in light and dark, 360 px overflow, skip link and keyboard checks: all pass. Signed-in Playwright flows (sign up, onboarding, feed filter, prepare and approve an application, approve an email and send it with a fake sender, Stripe test checkout, axe on app pages) are written and skip unless a separate test project is set (they refuse the production project); not run yet. Dependency audit clean after a `minimatch` override. No migration |
| T32 | Done (code) | 2026-12-15: Sentry error tracking (server, edge, browser loaded on demand, Edge Functions through a small reporter), off until a DSN is set; every event scrubbed (no user, IP, cookies, headers, body, query string; emails masked). `ops-alerts` Edge Function and migration 0024 post failed background work (job names, reason codes, counts) to a webhook every 15 minutes. Log review: user ids hashed, info lines as info. Slow query review: six foreign-key indexes added; `scripts/perf-check.py` times the feed and dashboard at 100,000 jobs (all under 42 ms). Cost per active user estimated in Memory.md. Migration 0024 run on the hosted project and checked |
| T33 | Done in code, not closed | 2026-12-15: hosting decided (Vercel Hobby plus the current Supabase project, D-055); runbook and launch checklist in `docs/Deployment.md`; production env checker `scripts/check-prod-env.mjs`; security headers. Closes when the founder finishes the launch steps and the production end-to-end run passes |
| T29 | Done (code) | 2026-12-15: founder approved building scraping of public job platforms (legal advice not yet received; recorded in Memory.md section 4). Worker frame in `worker/`: gate, polite fetcher (robots.txt, delays, honest user agent, stop on block, no logins), runner on the shared sync path, runbook and hosting notes in `worker/README.md`. No site is approved, so nothing runs |
| T30 | Not started | Needs a per-site approval with legal advice in Memory.md section 4 |
| T36 | Done (code) | 2026-12-24: `HunterEmailFinder` (one Domain Search with `provenance=found`, order founder, leader, hiring, generic careers inbox; Email Verifier in that order until one is valid, at most 3; accept-all is risky; inferred addresses never used), `EMAIL_FINDER_PROVIDER=hunter` with `HUNTER_API_KEY`, credits counted in the run summary, "Found on" in the draft editor. Migration 0027 (`contacts.role_kind`, `verified_at`, `found_from`). Not yet run against the live API (needs the founder's key) |
| T39 | Step 1 done (code) | 2026-12-24: follow-up drafts at 4 and 8 days in the same Gmail thread (own Message-ID, In-Reply-To, References), Mark as replied and Mark as bounced, Replied filter and reply rate, Settings toggle. Migration 0028, `schedule-followups` Edge Function (D-064). Step 2 (reading Gmail) later |
| T40 | Done (code) | 2026-12-24: "Companies you want to work at" under Outreach. Paste names, websites or careers links; ATS links are checked at once, other domains go to the registry and a few are checked while the user waits. A board feeds the company's jobs into matches (with a small bonus); a recent feed signal makes it a lead. 25 new companies a day on Free, 200 on Pro and Max. Migration 0031 (D-067) |
| T44 | Done (code) | 2026-12-24: `/ats-checker` (paste resume text and an optional job description; the same scoring as the signed-in check, with resume details read by fixed rules, no AI; 3 checks a day per network address, counted in the database by a hash; nothing stored), `/hiring` lists from `company_boards` (names, new-job counts and the company's own https site only; hourly), `/compare` (Backdoor, NextGenApply, Naukri; dated, sourced, no prices, not indexed until reviewed) and `/cold-email-templates`, all ending with a shared call to action from `landing-content.tsx`; footer "Free resources" links. Migration 0035 (D-071) |
| T43 | Done (code) | 2026-12-24: `sponsor_employers` filled by `pnpm sponsors:import --file <csv>` (UK register of licensed sponsors, DOL H-1B disclosure data saved as CSV, or the USCIS H-1B Employer Data Hub CSV; header decides). Names are matched in the database by one normalized key; `companies.sponsored_in` is set by a trigger and after each import; UK employers missing from the newest register are removed, US records count for 3 years. Profile: "I need a visa sponsor to work in" United States, United Kingdom. Feed: "Has sponsored before (public records)" filter and badge on rows and the job page, with wording that never promises sponsorship. Migration 0034 (D-070) |
| T42 | Done (code) | 2026-12-24: public `/start` (linked from the home page): five questions (role, level, location, remote, India or abroad) show up to 10 shared jobs through `preview_matches` (service role, no AI, title, company, location, work mode, level and date only; 10 previews an hour per hashed network address, counted in the database). The answers stay in a cookie for 7 days and fill onboarding step 1 until preferences are saved. Daily digest: `notification_preferences` (digest on by default, Settings switch), `send-digest` Edge Function (daily) listing new matches since the last digest, plain text, an unsubscribe page and one-click List-Unsubscribe. Sends nothing until a provider is approved (D-069). Migration 0033 |
| T41 | Done (code) | 2026-12-24: writing rules (sign-off, fact, avoid, subject style, other; one per kind, the newest replaces the old) saved from "Save as rule" under a draft and listed in Settings with Remove; drafts follow them and facts in them pass the honesty check (prompt v3). "Attach my resume to first emails" in Settings (default off): on approval the uploaded PDF (at most 2 MB) or a PDF made from the profile is stored, and `send-outreach` sends multipart/mixed; a missing file fails the email as `attachment_unavailable` and refunds it. Follow-ups never carry it. Migration 0032 (D-068) |
| T38 | Done (code) | 2026-12-24: signal feeds in the `refresh-leads` Edge Function (daily): YC directory (batch and founders where listed), Hacker News "Who is hiring?" posts written by founders, funding news (RSS headlines) and Product Hunt launches. Each feed records its terms; news sites and Product Hunt stay off because their terms need written permission. Signals older than 60 days are dropped; the same company from two feeds is one lead. Migration 0030 (D-066) |
| T37 | Done (code) | 2026-12-24: company leads (one per company, newest dated and linked signal), lead matches scored in each job search, "Companies with news, no job posted" on the Outreach tab, Write email for a lead (counts a startup lead and a draft; the email opens with the dated signal and never claims an open role), `recipient_load` (hashed recipients, ranked lower at 3 sends in 30 days, hidden at 6), lead companies looked up for contacts, follow-ups for lead emails. Migration 0029 (D-065). Nothing fills leads until T38 |

---

## Phase 0: Setup

### [x] T00. Project scaffold (S)
- Depends on: none
- Follow: `Architecture.md` (sections 2, 6, 11), `rules.md`
- Deliverables: Next.js App Router project with TypeScript strict, pnpm, Tailwind, ESLint, Prettier, Vitest, Playwright config; folder structure from `Architecture.md`; `.env.example` with all variables; env validation module (Zod) in `src/config`; `README.md` with run instructions; `docs/` folder with all docs; `CLAUDE.md` and `.github/copilot-instructions.md`.
- Acceptance: `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm test` all pass; a missing required env var fails with a clear message.
- Out of scope: any feature.

### [x] T01. Design tokens, fonts and theme (S)
- Depends on: T00
- Follow: `design.md` (sections 2, 3, 4, 12)
- Deliverables: CSS variables for light and dark in `globals.css`; Tailwind mapping to the tokens; Schibsted Grotesk loaded with `next/font/google`; `next-themes` with cookie persistence and no theme flash; theme toggle component; contrast check of every text and control pair recorded in `Memory.md`.
- Acceptance: switching theme changes all tokens; no hard-coded hex values outside `globals.css`; failing contrast pairs are adjusted and noted.
- Out of scope: components.

### [x] T02. UI primitives (M)
- Depends on: T01
- Follow: `design.md` (sections 6, 7, 8, 11)
- Deliverables: Button, Input, Textarea, Select, Checkbox, Radio, Switch, Badge (all statuses), Table, Panel, Tabs, Dialog, Drawer, Toast, Skeleton, Empty state, Tag input (multi-value), File drop, Stat group, Timeline step list, Page header; a development-only `/dev/ui` page showing all in light and dark.
- Acceptance: keyboard operable, visible focus, labels and error text patterns, correct radius per hierarchy, no gradients or panel shadows.
- Out of scope: feature-specific components.

## Phase 1: Foundation

### [x] T03. Supabase setup and baseline migration (M)
- Depends on: T00
- Follow: `DATABASE.md` (sections 1, 2, 3.1, 3.7, 5, 6, 7), `Architecture.md` (section 10)
- Deliverables: local Supabase config; migration creating enums, `profiles`, `candidate_profiles`, `notifications`, `audit_log`, `usage_counters`; `handle_new_user()` and `set_updated_at()` triggers; private `documents` bucket and storage policies; RLS policies for these tables; the three Supabase client helpers (browser, server, admin); generated `database.ts` types; seed script.
- Acceptance: creating an auth user creates `profiles` and `candidate_profiles`; a second user cannot read the first user's rows (test); `plan` cannot be changed by the user.
- Out of scope: other tables.

### [x] T04. Authentication (M)
- Depends on: T02, T03
- Follow: `PRD.md` 7.1, `appflow.md` sections 2 to 3
- Deliverables: sign-up, login, logout, forgot and reset password, Google sign-in, email verification flow, auth callback, middleware protecting `(app)` routes with return-to-page after login, session refresh.
- Acceptance: unauthenticated users are redirected; verified status is available to server code; errors are shown per `design.md` copy rules; rate limiting on auth forms.
- Out of scope: LinkedIn sign-in (V1.1).

### [x] T05. App shell (S)
- Depends on: T02, T04
- Follow: `design.md` 5.1, `appflow.md` 2
- Deliverables: signed-in layout with sidebar (Dashboard, Jobs, Applications, Outreach, Profile, Billing, Settings), top bar with theme toggle, user menu and notifications bell (list from `notifications`), responsive drawer below `lg`, placeholder pages with empty states, `loading.tsx` and `error.tsx`.
- Acceptance: navigation works at 360 px and desktop; active item styling per design; works in both themes.
- Out of scope: real page content.

## Phase 2: Profile and documents

### [x] T06. AI provider wrapper (M)
- Depends on: T03
- Follow: `rules.md` section 8, `Architecture.md` section 7
- Deliverables: `LLMProvider` interface; Groq implementation (model from `GROQ_MODEL`); `generateJson` with Zod validation, one repair retry, timeout and backoff; prompt folder structure; token and latency logging without content; a mock provider for tests.
- Acceptance: unit tests for validation failure, retry, timeout; no Groq import outside `groq.ts`.
- Out of scope: feature prompts.

### [x] T07. Onboarding step 1: preferences (S)
- Depends on: T05
- Follow: `PRD.md` 7.1, `appflow.md` 4
- Deliverables: preferences form (roles, locations, work modes, job types, experience level, optional work authorization with an "optional" label and short explanation), saved to `candidate_profiles`, resumable onboarding with progress indicator and dashboard checklist data.
- Acceptance: Zod validation on server; values persist; work authorization can be left blank or cleared.
- Out of scope: resume and LinkedIn.

### [x] T08. Resume upload (M)
- Depends on: T07
- Follow: `DATABASE.md` 3.2 and 6, `rules.md` section 10
- Deliverables: `resumes` migration with RLS; upload to `documents/{user_id}/resume/...` with size and type checks by content; primary resume logic; list and delete resume; signed URL download.
- Acceptance: only PDF and DOCX up to 5 MB; other files rejected with the standard message; storage policies tested for cross-user access.
- Out of scope: parsing.

### [x] T09. Document parsing and structured resume (L)
- Depends on: T06, T08
- Follow: `Architecture.md` 5.2, `DATABASE.md` 3.2, `rules.md` section 8
- Deliverables: choose and record PDF and DOCX extraction libraries (check they run on the chosen host options; record in `Memory.md`); text extraction service; LLM structuring into the profile schema (Zod); structured resume editor UI (sections: contact, summary, experience, education, skills, projects, certifications); confirm action.
- Acceptance: sample resumes (at least 5 varied PDFs and DOCX) parse into editable data; failures give a paste or retry path; no resume text in logs.
- Out of scope: tailoring.

### [x] T10. LinkedIn import, merge and search profile (L)
- Depends on: T09
- Follow: `PRD.md` 7.2 and 12, `appflow.md` 3 and 4, `DATABASE.md` 3.1 and 3.2, `rules.md` section 17
- Deliverables: `linkedin_imports` migration with RLS; `LinkedInProfileProvider` interface with a `disabled` default implementation and a provider slot for a licensed provider or worker adapter (gated by `LINKEDIN_PROFILE_FETCH` and an approval in `Memory.md`); URL input (primary) with clear "not available right now" handling that falls back to the other inputs; fallback inputs (LinkedIn profile PDF, data export files, pasted text) with in-app instructions; deterministic parsing for export CSV files, LLM structuring for PDF, fetched and pasted text; editor reusing the profile schema; merge service producing the merged candidate profile and `search_profile` (titles, keywords, skills, locations, seniority, queries); conflict resolution screen (onboarding step 4).
- Acceptance: with the provider disabled the URL step explains this and the three fallbacks work end to end; with a provider enabled, only the URL the user entered is fetched; conflicts are listed and resolvable; `search_profile` regenerates when preferences, resume or LinkedIn data change; no code logs in to LinkedIn or uses fake accounts.
- Out of scope: Sign in with LinkedIn (V1.1), job scraping.

### [x] T11. ATS resume check (M)
- Depends on: T09
- Follow: `PRD.md` 7.2, `DATABASE.md` 3.2
- Deliverables: `ats_checks` migration; deterministic checks (sections present, length, formatting risks, contact info, keyword coverage vs optional job text); optional LLM suggestions; score 0 to 100 with fixes in plain language; report UI under Profile; usage counter.
- Acceptance: unit tests for the scoring rules; plan limit enforced; report stored.
- Out of scope: public ATS page (V1.1).

## Phase 3: Jobs and categories

### [x] T12. Jobs schema, source framework and first sources (L)
- Depends on: T03
- Follow: `DATABASE.md` 3.3, `Architecture.md` 5.3 and 7
- Deliverables: migrations for `companies`, `contacts`, `jobs`, `job_matches`, `job_search_runs`, `job_sync_runs` with RLS and indexes; `JobSource` interface and registry reading `JOB_SOURCES_ENABLED`; normalization helpers; dedupe hash; first two adapters (founder chooses after reading terms; one public ATS endpoint type and one aggregator API are suggested); adapter unit tests with recorded fixtures.
- Acceptance: adapters return `NormalizedJob`; duplicates across sources merge; rate limiting and error handling per `rules.md`; nothing writes jobs except service code.
- Out of scope: scheduling, scoring.

### [x] T13. Global job sync (M)
- Depends on: T12
- Follow: `Architecture.md` 5.3 and 9
- Deliverables: `sync-jobs` Edge Function; Cron schedule; upsert and inactive handling; `job_sync_runs` logging; failure isolation per source.
- Acceptance: a failing source does not stop others; rerun is idempotent; run summary stored.
- Out of scope: per-user search.

### [x] T14. Per-user job search, scoring and progress screen (L)
- Depends on: T10, T12
- Follow: `Architecture.md` 5.3 and 5.4, `appflow.md` 3 and 5, `DATABASE.md` 7
- Deliverables: `request_job_search()` function with plan limit check; `run-job-search` Edge Function with queue claim; query builder from `search_profile`; source search calls with short-term caching of identical queries; deterministic scoring with weights in `config/constants.ts`; `job_matches` creation; onboarding step 5 progress screen; refresh button logic with limits; scheduled refresh; notification when ready.
- Acceptance: unit tests for scoring; a new user with a complete profile gets matches; no manual job entry exists; stuck runs are recovered.
- Out of scope: contact lookup and routing.

### [x] T15. Contact lookup and categorization (L)
- Depends on: T14
- Follow: `Architecture.md` 5.5 and 7, `appflow.md` 6, `PRD.md` 7.3
- Deliverables: `EmailFinder` interface; mock provider; placeholder for the real provider; `lookup-contacts` Edge Function with daily cap and caching; `jobs.route` update logic; pending timeout rule; contact selection helper for drafts.
- Acceptance: jobs end as `outreach` only with at least one `valid` contact; pending jobs fall back to `direct_apply` after the timeout; unit tests for routing; provider swap needs no change outside `lib/contacts`.
- Out of scope: drafting.

### [x] T16. Jobs feed with filters (L)
- Depends on: T15, T02
- Follow: `appflow.md` 7, `PRD.md` 7.4, `design.md` 6.6
- Deliverables: feed page with tabs (All, Outreach, Apply directly, Checking), search, filters (location, work mode, job type, experience level, posted, company, status, sort), URL-based state, keyset pagination, save and hide actions, empty and loading states, mobile layout.
- Acceptance: every filter works alone and combined; state survives reload; hidden jobs never return; feed query is paginated and indexed.
- Out of scope: job detail actions.

### [x] T17. Job detail (S)
- Depends on: T16
- Follow: `appflow.md` 8
- Deliverables: detail page with description (plain text), why-it-matches summary, category-specific action area (Write email, Prepare application, or existing item links), limit messages.
- Acceptance: correct action per category; description rendered as text only.
- Out of scope: the actions themselves.

## Phase 4: Apply directly

### [x] T18. Tailoring service, validation and PDF generation (L)
- Depends on: T09, T17
- Follow: `Architecture.md` 5.6, `DATABASE.md` 3.4 and 7, `rules.md` section 8
- Deliverables: `direct_applications` migration with RLS and transition functions; `create_direct_application()`; `prepare-application` Edge Function; tailoring and cover letter prompts; fact validation step writing `ai_flags`; PDF generation library chosen and recorded (must run on the chosen host options); generated PDF storage.
- Acceptance: output uses only source facts; unit tests for the validator with injected false facts; limits enforced; failed preparation moves to `failed` with retry.
- Out of scope: review UI.

### [x] T19. Review screen, applications list, mark applied (L)
- Depends on: T18
- Follow: `appflow.md` 9, `design.md` 6
- Deliverables: applications list with status badges and filters; review screen (tailored resume editor, cover letter editor, job description, AI flag handling, regenerate section); approve action; PDF download via signed URLs; "Open job site" (opens `apply_url` in a new tab); "Mark as applied"; cancel; notifications.
- Acceptance: only valid transitions are possible (also enforced in the database); user edits persist; the dashboard data reflects statuses; no submission to employer sites happens.
- Out of scope: proof, autofill.

## Phase 5: Outreach

### [x] T20. Gmail connection (L)
- Depends on: T05
- Follow: `Architecture.md` 5.10, `rules.md` sections 9 and 10, `DATABASE.md` 3.5
- Deliverables: Google Cloud project setup notes; OAuth flow requesting only `gmail.send`; callback route; AES-256-GCM token encryption; `gmail_connections` migration with column-level protection; connect and disconnect UI in Settings; token revocation; verification submission checklist in `Memory.md`.
- Acceptance: tokens never reach the client or logs; disconnect revokes at Google; works for listed test users; **start the Google verification process now**.
- Out of scope: sending.

### [x] T21. Outreach drafting, editor and list (L)
- Depends on: T15, T20
- Follow: `appflow.md` 10, `PRD.md` 7.6, `design.md` 6.13
- Deliverables: `outreach_messages`, `suppression_list`, `optout_tokens` migrations with RLS; `createOutreachDraft` action (best valid contact, usage limit, LLM draft under 150 words by default); draft editor UI; `approve_outreach()` function; outreach list with filters; "Skip" action.
- Acceptance: only `valid` contacts; draft edits persist; approval records `approved_at`; Connect Gmail prompt when not connected.
- Out of scope: sending, follow-ups.

### [x] T22. Sending engine (L)
- Depends on: T21
- Follow: `Architecture.md` 5.7, `rules.md` section 9
- Deliverables: `send-outreach` Edge Function; compare-and-set locking; recheck of suppression, caps, spacing, Gmail connection and contact status; MIME builder with opt-out footer and token; Gmail send with idempotency key; error mapping; scheduling logic honouring the daily cap and spacing; notifications for sent and failed.
- Acceptance: tests with a mock mail sender prove: no send without approval, no double send on retry, no send to suppressed addresses, caps and spacing respected, unknown-outcome failures are never auto-retried.
- Out of scope: reply tracking.

### [x] T23. Opt-out page and suppression (M)
- Depends on: T22
- Follow: `PRD.md` 7.6, `DATABASE.md` 3.5, `design.md` 10
- Deliverables: public `/optout/[token]` page and confirm action using a server route with the service role; global suppression insert; cancellation of pending messages to that address; rate limiting; plain confirmation text.
- Acceptance: invalid tokens reveal nothing; repeated use is safe; pending messages are cancelled; suppressed addresses can never be queued.
- Out of scope: user-level do-not-contact (V1.1).

## Phase 6: Dashboard

### [x] T24. Dashboard and notifications (M)
- Depends on: T19, T23
- Follow: `appflow.md` 11 and 14, `design.md` 6.13
- Deliverables: dashboard with two sections (Outreach, Applied directly) showing counts by status and recent lists; activity feed; onboarding checklist; notifications bell wiring and read state; links with filters applied.
- Acceptance: counts equal database counts; empty states guide the user; no replies, delivery status or proof appear.
- Out of scope: analytics.

## Phase 7: Billing

### [x] T25. Stripe billing and limits (L)
- Depends on: T24
- Follow: `PRD.md` 7.8 and 9, `Architecture.md` 5.9, `rules.md` section 7
- Deliverables: `subscriptions`, `webhook_events` migrations; `config/plans.ts` with placeholder plans and limits; Checkout, Customer Portal, webhook route with signature verification and idempotency; plan sync to `profiles.plan`; central `checkLimit()` and `increment_usage()` used by job searches, tailored applications, drafts, sends, ATS checks; billing page; restricted state on payment failure.
- Acceptance: Stripe test mode end to end; replayed webhooks are harmless; limits enforced on the server; no data deleted when restricted.
- Out of scope: Razorpay, packs.

## Phase 8: Account, legal, marketing

### [x] T26. Settings, data export and account deletion (M)
- Depends on: T05
- Follow: `appflow.md` 13, `DATABASE.md` section 8
- Deliverables: account settings, password change, theme, Gmail section link, export my data (JSON of user-owned rows and file links), delete account (type to confirm; deletes storage objects, revokes Gmail token, cascades rows, keeps minimal audit record).
- Acceptance: deletion leaves no user files or rows; export contains everything the user owns.
- Out of scope: notification preferences.

### [x] T27. Legal pages (S)
- Depends on: T02
- Follow: `PRD.md` section 12, `design.md` 10
- Deliverables: Terms and Privacy pages from templates marked "Template, pending legal review"; consent checkbox and links in sign-up; footer links.
- Acceptance: pages are reachable without login; wording does not promise outcomes.
- Out of scope: legal sign-off.

### [x] T28. Marketing site (M)
- Depends on: T27
- Follow: `design.md` 5.3 and 10
- Deliverables: landing page with the real product excerpt, how it works (two categories), pricing page reading from `config/plans.ts` (placeholders shown as "TBD" or hidden by a flag), FAQ, footer.
- Acceptance: no invented statistics, logos or testimonials; no gradients or stock imagery; works at 360 px and in both themes.
- Out of scope: SEO pages.

## Phase 9: Scraping (gated, only after the founder's recorded decision)

### [x] T29. Scraper worker foundation (L)
- Depends on: T14. Gate: founder records approval and legal advice in `Memory.md`.
- Follow: `Architecture.md` section 8, `rules.md` section 17
- Deliverables: `worker/` project with the `JobSource` adapter runner, rate limiter, honest user agent, backoff and stop-on-block behaviour, ingestion call into the same normalize and upsert path, enable flag `SCRAPER_SOURCES_ENABLED`, hosting notes, runbook.
- Acceptance: with the flag empty nothing runs; the worker never logs in anywhere; ingestion path reuses existing dedupe.
- Out of scope: specific sites.

### [ ] T30. First scraper adapters (L per source)
- Depends on: T29. Gate: per-source founder approval recorded in `Memory.md`.
- Follow: `rules.md` section 17
- Deliverables: one adapter per approved source with fixtures and parsing tests; removal switch; metrics on block rate. LinkedIn jobs last and only with explicit approval, or replace with a licensed data provider.
- Candidates (D-060, robots.txt checked 2026-12-15): YC Work at a Startup, Instahyre, Wellfound (Cloudflare challenge: likely blocked; a licensed data provider may be the way). Not candidates: LinkedIn, Naukri, Indeed, Internshala, Cutshort, Jack & Jill.
- Acceptance: public pages only; stops when blocked; product works fully without these adapters.
- Out of scope: any login-based collection.

## Phase 10: Hardening and launch

### [x] T31. Security, RLS tests, accessibility and end-to-end tests (L)
- Depends on: T25, T26, T30 (or T28 if scraping is skipped)
- Follow: `DATABASE.md` section 5, `rules.md` sections 10 and 12, `design.md` 11
- Deliverables: RLS test suite covering every table with two users; tests for send guards; Playwright smoke tests (sign up, onboarding, feed filter, prepare application, approve email with mock sender, checkout test mode); accessibility pass; dependency audit; rate limits review; log review for PII.
- Acceptance: all tests pass; no table is readable across users; no PII in logs.

### [x] T32. Observability and performance pass (M)
- Depends on: T31
- Deliverables: error tracking set up; structured log review; slow query review with indexes; feed and dashboard performance check; cost review for LLM and lookups; alerts for failed cron runs.
- Acceptance: errors reach the tracker; slowest queries are acceptable; cost per active user is estimated and recorded in `Memory.md`.

### [ ] T33. Deployment and launch checklist (M)
- Depends on: T32
- Follow: `Architecture.md` section 12, `ImplementationPlan.md` section 6
- Deliverables: hosting decision recorded; production Supabase, domain, environment variables, Stripe live mode, Google OAuth production settings and verification status, Cron schedules enabled, backups, legal pages reviewed, launch checklist signed off.
- Acceptance: all items in `ImplementationPlan.md` Section 6 are met; a real end-to-end run on production passes.

## Phase 11: More jobs and startup outreach (D-058, D-059, D-060)

### [x] T34. More job sources for India and abroad (M)
- Depends on: T13
- Follow: `Memory.md` D-060 and section 8 "Job source terms read 2026-12-15", `rules.md` section 7
- Deliverables: adapters for Ashby, Workable, SmartRecruiters and Keka public boards, Himalayas and Remote OK APIs, Hacker News "Who is hiring?"; Adzuna across several countries; source credits in the feed and job detail; fixtures and tests; Edge copies.
- Acceptance: each source runs one page per sync call and isolates failures; credits shown where terms require them; no new dependency; tests, tsc and lint pass.

### [x] T35. Company registry and automatic ATS detection (L)
- Depends on: T34
- Deliverables: migration for a `company_boards` table (company, domain, country, ATS kind, board token, Keka portal, status, last checked) with RLS (service role only); a detector that, given a domain or company name, tries the Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Keka endpoints and records the one that answers; crawl sources read their boards from the table instead of `config/job-boards.ts` (the file seeds it); discovery feeds that add companies: employers seen in Adzuna, Himalayas, Remote OK and HN results, and the YC company directory (yc-oss `companies/all.json`, hiring companies only).
- Acceptance: a new company found by any source gets a direct ATS feed within one day when it has one; a board that stops answering is paused, not deleted; migration tests pass.

### [x] T36. Real email finder: Hunter (M)
- Depends on: T15
- Deliverables: `HunterEmailFinder` behind the `EmailFinder` interface (Domain Search with role hints such as founder, CEO, CTO, engineering, talent; Email Verifier for the chosen address), `EMAIL_FINDER_PROVIDER=hunter`, credit use logged as counts; tests with recorded responses.
- Contact order: founder or CEO, then CTO or engineering lead, then talent or HR, then a generic hiring or careers inbox. If the first choice is not verified, try the next (backup contact). Keep only addresses on the company's own domain with status valid; accept-all is risky and never sent to; never build an address from a name pattern (D-038).
- Migration 0027: `contacts.role_kind` (founder, leader, hiring, generic), `verified_at`, `found_from` (the page or service the address came from, shown in the draft editor). `source` already holds mock or hunter.
- Env: `HUNTER_API_KEY` in `env.ts`, `.env.example` and `prod-env.ts`; `hunter.ts` in the Edge copy list. Tests with recorded Hunter responses in `tests/fixtures/contacts/`.
- Acceptance: only verified addresses on the company's domain are stored (D-038 rules unchanged); the daily cap and per-company cache hold; works on Hunter Free.

### [x] T37. Company leads: outreach without a posted job (L)
- Done in code 2026-12-24 (D-065; migration 0029 written and checked locally, not yet on the hosted project). Leads appear once a T38 feed writes them through `upsert_company_lead`.
- Depends on: T35, T36. Decision: D-058
- Deliverables: migration for `company_leads` (company, signal kind, signal date, signal summary, source link, founders) and lead matches per user; outreach emails reference either a job or a lead; the draft prompt uses the signal ("raised a Series A last week"); leads under the Outreach tab with a "No job posted" badge; scoring of leads against the user's profile (industry, stage, location, skills in the company description).
- "Less crowded" founders: a service-only table `recipient_load` (SHA-256 hash of the address, sends in the last 30 days across all users, last send date; no plain addresses). The lead scorer ranks a contact lower at 3 or more sends and hides it at 6 or more.
- Signals with dates: each lead shows why it is there ("raised a Series A on 12 Dec") with a link; the draft prompt opens with that signal.
- Acceptance: a user can draft, approve and send an email for a lead exactly as for a job; opt-out, caps and approval rules unchanged; no lead is shown without a dated, linked signal.

### [x] T38. Signal feeds for leads (M per feed)
- Done in code 2026-12-24 (D-066; migration 0030 written and checked locally, not yet on the hosted project). Running now: YC and HN once `LEAD_FEEDS_ENABLED=yc,hn` is set. Built but off: Inc42, Entrackr (their terms forbid automated or commercial use without written consent) and Product Hunt (its API forbids commercial use without permission).
- Depends on: T37
- Deliverables: YC directory (hiring companies, batch as the signal, founder names), HN "Who is hiring?" posts written by founders, Indian startup funding news (daily roundups; read each site's terms first and record them in `Memory.md`), Product Hunt launches through its API.
- Acceptance: each feed records its terms; signals older than 60 days are not shown; the same company from two feeds is one lead.

## Phase 12: Follow-ups, own companies and growth (added 2026-12-24)

### [ ] T39. Follow-ups, replies and bounces (L)
- Status: Step 1 done in code 2026-12-24 (D-064; migration 0028 written and checked locally, not yet on the hosted project). Step 2 open.
- Depends on: T22
- [x] Step 1 (works with the current `gmail.send` scope):
  - Migration 0028 on `outreach_messages`: `rfc_message_id`, `followup_step` (0, 1 or 2), `due_at`, `replied_at`, `bounced_at`; functions `mark_outreach_replied(id)` and `mark_outreach_bounced(id)`. A reply cancels every pending follow-up in that thread. A bounce adds the address to `suppression_list` with reason `bounce`, marks the contact invalid, and queues a lookup for the next contact.
  - Threading: `buildRawMessage` gets an optional Message-ID that Doorstep creates and stores for each first email, plus In-Reply-To and References for follow-ups; `send.ts` passes the stored `gmail_thread_id` so the follow-up lands in the same Gmail thread (`gmail.send` cannot read the sent message back).
  - Schedule: `followupDays: [4, 8]` replaces `followupAfterDays: 5`. A Cron step writes the follow-up draft when it is due.
  - Approval: each follow-up is a draft that needs one tap to approve, with a "Follow-up ready" notification (rules.md section 8 unchanged).
  - Prompt `outreach-followup.ts`: at most 60 words, no new claims.
  - UI: "Mark as replied" and "Mark as bounced" on the outreach list and detail, a Replied status, reply count and reply rate on the dashboard; Settings uses `followups_enabled`.
  - Limits: follow-ups count toward the daily cap but not the monthly `outreach_sent` total.
  - Built: migration 0028 (`claim_due_followups`, `create_followup_draft`, `mark_outreach_replied`, `mark_outreach_bounced`; `approve_outreach`, `claim_outreach_sends`, `complete_outreach_send`, `fail_outreach_send`, `release_outreach_send` updated), `src/lib/outreach/followup.ts` and `followup-store.ts`, Edge Function `schedule-followups` (every 15 minutes), the prompt, threading in `mime.ts`, `gmail/send.ts` and `outreach/send.ts`. The mark buttons are on the email's page (sent emails only); the list shows the Replied or Bounced badge, "Follow-up N" and a Replied filter. Without the Groq key (D-033) the follow-up is a fixed short note; the model's text is used only when it adds no number or name and stays under 60 words.
- [ ] Step 2 (later, only once paying users justify Google's yearly security assessment for the restricted `gmail.metadata` scope): read Gmail history, match In-Reply-To against `rfc_message_id`, mailer-daemon messages are bounces, messages from the company's domain are replies.

### [x] T40. Your own target companies (M)
- Done in code 2026-12-24 (D-067; migration 0031 written and checked locally, not yet on the hosted project). The daily limit is its own count, not the monthly `leads_unlocked` (see D-067); writing to such a company still counts one `leads_unlocked`.
- Depends on: T35 (leads part: T37)
- Migration: `user_target_companies` (user, domain, name, status pending, board found, lead or none, linked board or lead), RLS owner only.
- Flow: a box under Outreach to paste company names, domains or careers links; a server action normalizes them and calls `add_company_candidates` and `detectBoard` (T35). A company with a board feeds its jobs into the user's matches; one without a board becomes a lead once T37 is in.
- Limit: 25 a day on Free and 200 on paid plans, counted under `leads_unlocked`.

### [x] T41. Writing rules and resume attachment (M)
- Done in code 2026-12-24 (D-068; migration 0032 written and checked locally, not yet on the hosted project). The resume is prepared when the user approves the email; `send-outreach` must be redeployed with 0032 to attach it.
- Depends on: T21
- Migration: `user_writing_rules` (user, kind sign-off, fact, avoid, subject style or other, text); a new rule of the same kind replaces the old one; RLS owner only.
- Prompt: the draft prompt adds the rules and the draft check treats them as true facts. "Save as rule" in the draft editor; Settings lists the rules.
- Attachment: `buildRawMessage` builds multipart/mixed with the resume as a PDF (the stored upload when it is a PDF, otherwise one made with pdf-lib), an `attach_resume` setting, 2 MB cap; the prompt no longer says "no attachments".

### [x] T42. Preview before sign-up and a daily digest (M)
- Done in code 2026-12-24 (D-069; migration 0033 written and checked locally, not yet on the hosted project). The digest is built and tested but sends nothing until the founder approves a transactional email provider (Resend is the candidate) and sets its secrets.
- Depends on: T14
- Preview: public `/start` with a 5-question quiz (role, level, location, remote, India or abroad); security-definer `preview_matches(filters)` returns up to 10 shared jobs with limited columns, rate limited by IP, no AI call; answers kept in a cookie and filled into onboarding after sign-up.
- Digest: Edge Function `send-digest` runs daily and emails new matches since the last digest with an unsubscribe link. Needs a transactional email provider (new dependency, founder approval) and brings in notification preferences from the V1.1 backlog.

### [x] T43. Visa sponsorship filter (M)
- Done in code 2026-12-24 (D-070; migration 0034 written and checked locally, not yet on the hosted project). No record is imported yet: the founder downloads the files and runs `pnpm sponsors:import` each quarter.
- Depends on: T16
- Data: US Department of Labor H-1B employer disclosure data and the UK register of licensed sponsors, imported quarterly.
- Migration: `sponsor_employers` (country, normalized name, last seen, source) and `companies.sponsored_in`, matched by name.
- UI: structured work authorization choices ("needs sponsorship in US, UK"), a feed filter and a badge "Has sponsored before (public records)". Name matching misses some companies, so the wording never promises sponsorship.

### [x] T44. Free resources and comparison pages (S to M)
- Done in code 2026-12-24 (D-071; migration 0035 written and checked locally, not yet on the hosted project). The comparison pages are not indexed by search engines until the founder reviews them (`reviewed` in `src/lib/marketing/comparisons.ts`).
- Depends on: T11, T35
- Public ATS checker (V1.1 backlog item), 3 checks a day per IP.
- Hiring lists from `company_boards` (for example "Indian startups hiring on Greenhouse this week"): company names, job counts and links to the employer's own site only, never contacts.
- Honest comparison pages (Backdoor, NextGenApply, Naukri) and cold email templates under `src/app/(marketing)`, reusing `landing-content.tsx`.

---

## Backlog (not scheduled)

V1.1: manual mark as replied and do-not-contact, one follow-up, auto-send mode, saved searches and alerts, multiple resumes, DOCX export, public ATS checker, optional "both options" per job, Sign in with LinkedIn, notification preferences and emails, retention jobs.
V2 and later: see `PRD.md` Section 6.
