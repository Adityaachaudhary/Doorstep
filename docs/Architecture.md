# Doorstep: Architecture

- Status: Draft v0.2 (2026-11-28). Replaces v0.1.
- Read with: `PRD.md` (what to build), `appflow.md` (screens and flows), `DATABASE.md` (schema and security), `rules.md` (how to write code)
- Principle: simple, portable, and safe. A solo developer with Claude and Copilot must be able to understand every part.
- There is ONE application role (user). No admin console, no operator tools, no human in the loop.

---

## 1. Architecture principles

1. **One main codebase, one database.** A Next.js app plus Supabase (Postgres, Auth, Storage, Edge Functions, Cron). The only extra deployable is the optional scraper worker (Section 8).
2. **Security lives in the database.** Row Level Security (RLS) protects data. UI checks are convenience only.
3. **External services sit behind interfaces.** Job sources, email finder, LLM, mail sender and payments are adapters. Swapping Groq for another model, or one email-finder vendor for another, changes one folder, not the app.
4. **Background work is explicit and queue-based.** Slow work (job search, contact lookup, tailoring, sending) runs outside page requests. The database acts as the queue: a user action inserts a row with a queued status, and Supabase Cron triggers Edge Functions that process queued rows.
5. **Portable hosting.** Hosting for the Next.js app is undecided (Cloudflare or Vercel). Do not use host-specific features (Section 12).
6. **The user stays in control.** No email is sent without per-email user approval. Doorstep never submits an application for the user.
7. **Idempotent and observable.** Every external side effect (sending email, Stripe webhooks, job sync) can be retried safely and leaves a log.
8. **Scraping is isolated and gated.** Scrapers never run inside the web app or Edge Functions and are disabled unless explicitly enabled (see PRD Section 12).

## 2. Tech stack

Install the current stable version of each package at scaffold time and pin it in `package.json`. Do not assume version numbers from this document.

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict mode) | No `any` unless justified in a comment |
| Framework | Next.js (App Router) | Server Components by default, Server Actions for mutations |
| Package manager | pnpm | Node LTS |
| Styling | Tailwind CSS with CSS variable design tokens | Tokens in `design.md` |
| UI primitives | Radix UI primitives (shadcn/ui-style, fully restyled to `design.md`) | Never ship the default shadcn look |
| Icons | lucide-react | Stroke 1.5 |
| Forms and validation | React Hook Form + Zod | Zod schemas shared by client and server |
| Theme | next-themes | Light, dark, system |
| Database and auth | Supabase (Postgres, Auth, Storage, RLS) | `@supabase/ssr` for Next.js |
| Background jobs | Supabase Edge Functions + Supabase Cron (pg_cron) | Deno runtime; polling a queue every minute |
| LLM | Groq API (placeholder, replaceable) | Via `LLMProvider`; OpenAI-compatible client or `groq-sdk` |
| Payments | Stripe (Checkout, Customer Portal, Webhooks) | USD for V1 |
| Outreach email | Gmail API, `gmail.send` scope only | OAuth flow separate from login |
| App notification email | Provider TBD (Resend is a candidate) | Interface only in V1 |
| Document parsing | PDF, DOCX, ZIP and CSV text extraction libraries (for example `unpdf`, `mammoth`, a ZIP reader) | Server only; chosen in task T09 |
| PDF generation | A PDF library chosen in task T18 (for example `pdf-lib` or `@react-pdf/renderer`) | Must run on the chosen host |
| Scraper worker (gated) | Node worker with HTTP fetching and, if unavoidable, a headless browser | Separate deployable; host TBD |
| Dates | date-fns | |
| Testing | Vitest (unit), Playwright (end to end smoke) | |
| Lint and format | ESLint + Prettier | CI must pass |

## 3. System overview

```
                         Browser (Next.js client)
                                  |
                  Server Components / Server Actions / Route Handlers
                                  |
      +---------------------------+------------------------------+
      |                           |                              |
 Supabase Auth              Supabase Postgres               Supabase Storage
(sessions, Google)       (RLS-protected tables;           (private 'documents' bucket)
                          queue rows with statuses)
      |                           ^                              ^
      |                           |                              |
      |      Supabase Edge Functions (service role), run by Cron  |
      |  sync-jobs | run-job-search | lookup-contacts |           |
      |  prepare-application | send-outreach                      |
      |                           ^
      |              Scraper worker (separate, gated, service role)
      |
 External adapters (all behind interfaces in src/lib):
 JobSource (APIs, public ATS endpoints, scrapers) | EmailFinder | Groq LLM | Gmail API | Stripe
```

## 4. The data pipeline in one picture

```
Profile preferences + Resume + LinkedIn data
              |
              v
  Merged candidate profile  ->  Search profile (titles, skills, keywords, locations, seniority)
              |
              v
  run-job-search (per user)  --queries-->  JobSource adapters  -->  normalize + dedupe  -->  jobs
              |
              v
  Relevance scoring  -->  job_matches (the user's feed)
              |
              v
  Companies of matched jobs  -->  lookup-contacts (cached, capped)  -->  contacts
              |
              +--> valid contact found  --> jobs.route = 'outreach'      --> Outreach flow
              +--> none / not found     --> jobs.route = 'direct_apply'  --> Apply directly flow
```

## 5. Core flows

### 5.1 Authentication
1. User signs up with email or Google through Supabase Auth.
2. A database trigger creates `profiles` and `candidate_profiles`.
3. The Next.js proxy (named `middleware` before Next.js 16) refreshes the session cookie and protects `(app)` routes.
4. There is no role check; RLS ensures users see only their own data.

### 5.2 Profile, LinkedIn import and resume
1. Onboarding saves preferences to `candidate_profiles`.
2. Resume upload: the browser uploads the file straight to the `documents` bucket with a signed upload token from a Server Action, so files never pass through the web host (D-056; DATABASE.md section 6). The server then checks it by content, a server function extracts text, and `LLMProvider.generateJson` converts it to the structured profile schema (validated by Zod). The user reviews and edits.
3. LinkedIn import: the user enters their LinkedIn profile URL. `LinkedInProfileProvider.fetchProfile(url)` returns the available public profile data (the provider is gated and disabled by default; see Section 8). Fallbacks: the user uploads the LinkedIn profile PDF or data export (ZIP or CSV files; same direct upload, and the file is removed as soon as it is read), or pastes text. Export CSVs are parsed deterministically; PDFs, fetched text and pasted text go through the same LLM structuring step. Result saved in `linkedin_imports` with its `source`.
4. A merge service builds the **merged candidate profile** and the **search profile** and stores `search_profile` on `candidate_profiles`. Conflicts (for example two different current titles) are returned to the UI for the user to resolve.
5. When both a resume (or LinkedIn data) and preferences exist, the first job search is queued automatically.

### 5.3 Job discovery
Two cooperating processes:

**Global ingestion (`sync-jobs`, scheduled).** Keeps the shared `jobs` table fresh for broad sources that can be crawled (for example public ATS job boards for a list of companies).
```
Cron (every few hours) -> sync-jobs
  -> for each enabled JobSource with crawl(): fetch with rate limiting
  -> normalize -> compute dedupe_hash -> upsert jobs; set is_active=false on missing/expired
  -> write job_sync_runs
```

**Per-user search (`run-job-search`).**
```
User finishes onboarding / presses Refresh / scheduled refresh
  -> request_job_search(): checks plan limit, inserts job_search_runs (queued)
Cron (every minute) -> run-job-search claims queued runs
  1. build queries from search_profile (limit queries per run)
  2. for each source with search(): call with the queries (reuse cached results from the last N hours for identical queries)
  3. normalize and upsert jobs (same dedupe)
  4. score every new or existing candidate job for this user (Section 5.4) and upsert job_matches above the minimum score
  5. mark companies without a fresh contact lookup as pending
  6. mark the run completed; create a notification "Your jobs are ready"
```

### 5.4 Relevance scoring (V1, deterministic)
Score 0 to 100 from weighted signals, with weights in `config/constants.ts`:
title match against `search_profile.titles` (highest), skills and keyword overlap with the description, location and work mode match, job type match, experience level match, and recency. Jobs below `MIN_MATCH_SCORE` are not added to the feed. An optional LLM re-rank of the top results is a later improvement.

### 5.5 Contact lookup and categorization
```
Cron (every minute) -> lookup-contacts
  -> claim companies with contact_lookup_status = 'pending' that appear in some user's matches (daily cap, oldest first)
  -> EmailFinder.findContacts(company) -> store contacts with email_status
  -> company.contact_lookup_status = 'found' if at least one contact has status 'valid', else 'not_found' ('error' on failure, retried later)
  -> update jobs.route for the company's jobs: 'outreach' if found, else 'direct_apply'
```
Rules: lookups are cached per company for `CONTACT_LOOKUP_TTL_DAYS`; there is a global daily lookup cap to control cost; a job stays `pending` for at most `ROUTE_PENDING_MAX_HOURS`, after which it becomes `direct_apply` so the user is never stuck.

### 5.6 Apply directly
```
User opens an Apply directly job -> "Prepare application"
  1. create_direct_application(job_id, resume_id): plan limit check, row status 'preparing'
Cron (every minute) -> prepare-application claims 'preparing' rows
  2. LLMProvider tailors the resume (structured JSON) and writes a cover letter, using only user data
  3. validation step compares employers, titles, dates and skills against source data; mismatches go to ai_flags
  4. status -> 'ready_for_review'; notification
User opens the review screen
  5. edits text, approves (approve_direct_application) -> status 'approved', docs_approved_at set
  6. server generates PDFs (resume and cover letter) and stores them in documents/{user_id}/generated
  7. user downloads, presses "Open job site" (opens jobs.apply_url in a new tab)
  8. user presses "Mark as applied" (mark_applied) -> status 'applied', applied_at set
```
Doorstep never submits anything to the employer.

### 5.7 Outreach
```
User opens an Outreach job -> "Write email"
  1. Server Action createOutreachDraft(jobId): picks the best valid contact for the company
  2. LLMProvider drafts subject and body from resume + LinkedIn + job + contact -> outreach_messages 'draft'
User edits and presses "Approve and schedule"
  3. approve_outreach(): re-checks plan limit, daily cap, contact valid, suppression; status 'approved', scheduled_for set
Cron (every 5 minutes) -> send-outreach
  4. claim due 'approved' messages; for each:
     a. re-check suppression, daily cap and spacing, Gmail connection, email_status
     b. compare-and-set status 'approved' -> 'sending'
     c. build MIME, append opt-out footer and token link, send via Gmail API
     d. store gmail_message_id and thread id, status 'sent', sent_at
     e. on error: status 'failed' with error_code; never auto-retry a message that may have been sent
Recipient opens the opt-out link -> token validated -> suppression_list row -> pending messages to that email cancelled
```
V1 tracks status up to `sent` or `failed`. Replies, delivery status and bounces are V2. Manual "mark as replied" and one follow-up are V1.1.

### 5.8 Dashboard
Reads `outreach_messages` and `direct_applications` for the signed-in user: exact counts per status (database counts under RLS), the latest changed items, and a recent activity feed derived from the timestamps on those rows (`lib/dashboard/activity.ts`). The top bar bell reads `notifications` (latest items and the unread count) and marks them read when opened. No special tables.

### 5.9 Billing
```
Pricing page -> Server Action createCheckoutSession(plan) -> Stripe Checkout -> success redirect
Stripe webhook -> /api/webhooks/stripe -> verify signature -> insert webhook_events (unique event id)
  -> upsert subscriptions -> update profiles.plan
App reads plan limits from src/config/plans.ts and usage_counters
```

### 5.10 Gmail connection
1. User clicks "Connect Gmail" in settings. This is a separate Google OAuth flow from sign-in, requesting only `gmail.send` (plus minimal identity scopes).
2. The callback Route Handler exchanges the code for tokens on the server.
3. The refresh token is encrypted (AES-256-GCM, key from `TOKEN_ENCRYPTION_KEY`) and stored in `gmail_connections`. Tokens are never sent to the browser or logged.
4. Disconnect revokes the token at Google and deletes the row.
5. While the Google app is in "Testing" mode, only listed test users can connect and refresh tokens expire quickly. Verify against current Google documentation and submit app verification early (task T20).

## 6. Folder structure

```
doorstep/
├─ docs/                          PRD.md, appflow.md, Architecture.md, DATABASE.md, rules.md, design.md,
│                                 Task.md, ImplementationPlan.md, Memory.md
├─ CLAUDE.md                      Pointer file for Claude (reads docs first)
├─ .github/
│  └─ copilot-instructions.md     Pointer file for GitHub Copilot
├─ public/                        Static assets (logo SVG, favicon)
├─ src/
│  ├─ app/
│  │  ├─ (marketing)/             Public pages
│  │  │  ├─ page.tsx              Landing
│  │  │  ├─ pricing/
│  │  │  ├─ how-it-works/
│  │  │  ├─ terms/
│  │  │  ├─ privacy/
│  │  │  └─ optout/[token]/       Recipient opt-out page
│  │  ├─ (auth)/
│  │  │  ├─ login/
│  │  │  ├─ signup/
│  │  │  ├─ forgot-password/
│  │  │  └─ auth/callback/        Supabase auth callback
│  │  ├─ (app)/                   Signed-in area (shared shell layout)
│  │  │  ├─ onboarding/           Steps: profile, resume, LinkedIn, finding jobs
│  │  │  ├─ dashboard/            Outreach and Applied directly sections
│  │  │  ├─ jobs/                 Feed with filters, [id] job detail
│  │  │  ├─ applications/         List and [id] review screen (Apply directly)
│  │  │  ├─ outreach/             List and [id] draft editor
│  │  │  ├─ profile/              Preferences, resume, LinkedIn data, ATS report
│  │  │  ├─ billing/
│  │  │  └─ settings/             Account, Gmail, theme, export and delete
│  │  ├─ api/
│  │  │  ├─ webhooks/stripe/route.ts
│  │  │  ├─ gmail/callback/route.ts
│  │  │  └─ optout/route.ts       Opt-out confirm (form POST, service role)
│  │  ├─ layout.tsx
│  │  └─ globals.css              Design tokens (see design.md)
│  ├─ components/
│  │  ├─ ui/                      Primitives: button, input, select, dialog, toast, badge, table...
│  │  ├─ layout/                  App shell, sidebar, topbar, page header
│  │  └─ features/                jobs/, outreach/, applications/, profile/, dashboard/, billing/
│  ├─ lib/
│  │  ├─ supabase/                client.ts, server.ts, admin.ts, middleware.ts
│  │  ├─ ai/                      provider.ts (interface), groq.ts, prompts/, schemas/
│  │  ├─ gmail/                   oauth.ts, send.ts, mime.ts, crypto.ts
│  │  ├─ jobs-sources/            types.ts, registry.ts, one file per source adapter (scrapers live in worker/)
│  │  ├─ matching/                search-profile.ts, score.ts, categorize.ts
│  │  ├─ contacts/                types.ts, mock.ts, provider adapters
│  ├─ linkedin/                types.ts, disabled.ts (default), provider adapters (gated)
│  │  ├─ documents/               parse.ts (resume, LinkedIn PDF/CSV/text), structure.ts, pdf.ts, ats.ts
│  │  ├─ billing/                 stripe.ts, limits.ts
│  │  ├─ errors.ts                AppError, error codes, ActionResult helpers
│  │  ├─ logger.ts                Structured logger with PII redaction
│  │  └─ utils.ts
│  ├─ server/
│  │  ├─ actions/                 Server Actions by feature
│  │  └─ services/                Business logic called by actions and functions
│  ├─ config/
│  │  ├─ plans.ts                 Plan names, prices (placeholders), limits
│  │  ├─ constants.ts             Caps, spacing, TTLs, scoring weights, file limits
│  │  └─ site.ts                  App name, URLs, legal text constants
│  ├─ types/                      Shared types; database.ts generated from Supabase
│  └─ proxy.ts                    Session refresh and route protection (Next.js 16 name for middleware)
├─ supabase/
│  ├─ migrations/                 Timestamped SQL migrations (source of truth for schema)
│  ├─ functions/                  Edge Functions: sync-jobs, run-job-search, lookup-contacts,
│  │                              prepare-application, send-outreach
│  ├─ seed.sql                    Dev seed data
│  └─ config.toml
├─ worker/                        Scraper worker (gated, separate deployable; see Section 8)
│  ├─ src/adapters/               One file per scraped source, disabled by default
│  └─ README.md
├─ tests/
│  ├─ unit/
│  └─ e2e/
├─ .env.example
├─ package.json
└─ README.md
```

Placement rules:
- Page files in `app/` stay thin: fetch data, render components, call actions.
- Business logic lives in `src/server/services/`, not in components or route handlers.
- Anything that talks to a third party lives in `src/lib/<service>/` behind an interface.
- Edge Functions import shared logic only when it is runtime-neutral; otherwise duplicate minimal code and note it in `Memory.md`.

## 7. Adapter interfaces (contracts)

Keep these signatures stable. New providers implement them.

```ts
// src/lib/jobs-sources/types.ts
export interface NormalizedJob {
  source: string;                          // adapter id, for example "greenhouse"
  sourceKind: "api" | "ats_public" | "scraper";
  sourceJobId: string;
  title: string;
  companyName: string;
  companyDomain?: string;
  location?: string;
  country?: string;
  workMode?: "remote" | "hybrid" | "onsite";
  jobType?: "full_time" | "part_time" | "internship" | "contract";
  experienceLevel?: "student" | "entry" | "mid" | "senior";
  description: string;                     // plain text (sanitized)
  applyUrl: string;
  postedAt?: Date;
  raw: unknown;
}
export interface JobSearchQuery {
  keywords: string[];
  locations: string[];
  workModes?: string[];
  jobTypes?: string[];
  postedWithinDays?: number;
}
export interface JobSource {
  id: string;
  kind: "api" | "ats_public" | "scraper";
  search?(q: JobSearchQuery, cursor?: string): Promise<{ jobs: NormalizedJob[]; nextCursor?: string }>;
  crawl?(params: { cursor?: string; since?: Date }): Promise<{ jobs: NormalizedJob[]; nextCursor?: string }>;
}

// src/lib/contacts/types.ts
export type EmailStatus = "unknown" | "valid" | "risky" | "invalid";
export interface FoundContact {
  fullName?: string;
  title?: string;
  email: string;
  emailStatus: EmailStatus;
  source: string;                          // provider id
}
export interface EmailFinder {
  id: string;
  findContacts(input: { companyName: string; companyDomain?: string; roleHints?: string[] }): Promise<FoundContact[]>;
}

// src/lib/ai/provider.ts
export interface LLMProvider {
  generateText(input: { system: string; prompt: string; maxTokens?: number; temperature?: number }): Promise<string>;
  generateJson<T>(input: { system: string; prompt: string; schema: import("zod").ZodType<T>; maxTokens?: number }): Promise<T>;
}

// src/lib/linkedin/types.ts
export interface LinkedInProfileProvider {
  id: string;
  // Returns text or structured data for the profile at the URL the user entered for themselves.
  fetchProfile(url: string): Promise<{ text: string; structured?: unknown; source: string }>;
}

// src/lib/gmail/send.ts
export interface MailSender {
  // raw: the RFC 2822 email with the opt-out footer (lib/gmail/mime.ts). Never throws: "unknown" means it may
  // have been sent and must not be retried (T22).
  send(mail: { refreshTokenEncrypted: string; raw: string }): Promise<
    | { status: "sent"; messageId: string | null; threadId: string | null }
    | { status: "not_sent"; code: string; retry: boolean }
    | { status: "unknown" }>;
}
```

Notes:
- Candidate job sources to evaluate first (check terms, limits and coverage before enabling): public job-board endpoints of applicant tracking systems such as Greenhouse, Lever and Ashby; aggregator APIs such as Adzuna or JSearch; remote-job feeds such as Remotive. Treat this list as unverified ideas, not commitments. Enabled sources are listed in `JOB_SOURCES_ENABLED`.
- The email-finder provider is a placeholder. Development uses `contacts/mock.ts`.
- The LLM provider is Groq for now. The model name comes from an environment variable.

## 8. Scraper worker (gated)

Purpose: collect public job postings from sites that have no API, if and when the founder approves each source.

- Separate deployable in `worker/` (T29, D-057): a plain Node program (`node worker/src/main.mts`, no packages) run on a schedule. Not on Vercel (fair use forbids scrapers) and not in Supabase Edge Functions. Hosting is undecided (a small container or server). Runbook and hosting notes: `worker/README.md`.
- Every request goes through one polite fetcher (`worker/src/fetcher.mts`): https and declared hosts only, robots.txt, at least 2 s between requests to a host, honest user agent, no cookies or credentials, and a block (401/403/429 repeated, challenge, login wall) stops the source for the run and ends its sweep with a `blocked` error in `job_sync_runs`.
- Each adapter implements `JobSource` with `kind: "scraper"`, lives in `worker/src/adapters/`, is **disabled by default**, and is enabled only when its id appears in `SCRAPER_SOURCES_ENABLED` and the founder has recorded an approval in `Memory.md` (mirrored in `worker/src/approvals.mts`, with legal advice noted; a unit test keeps the two in step).
- Constraints: public pages only; no login, no fake or borrowed accounts; low request rates with delays; identify the worker honestly in its user agent; stop and back off when blocked, never evade blocks or CAPTCHAs; keep only the fields in `NormalizedJob`; link to the original posting.
- Output: the worker writes normalized jobs to Supabase through a service-role ingestion function, the same path used by `sync-jobs`.
- The LinkedIn profile provider (fetching a user's own profile from the URL they entered) follows the same gate: implemented behind `LinkedInProfileProvider`, `LINKEDIN_PROFILE_FETCH=disabled` by default, enabled only with a recorded approval. It may use a licensed data provider or a worker adapter. The upload and paste fallbacks always remain.
- LinkedIn jobs are the highest-risk source (terms of use, blocking). Build them last and prefer a licensed data provider if possible. Legal advice first.
- If a scraper is removed or blocked, the product must keep working on API and ATS sources alone.

## 9. Background jobs and scheduling

| Function | Trigger | What it does |
|---|---|---|
| `sync-jobs` | Cron, every few hours | Crawl enabled sources; normalize, dedupe, upsert; log run |
| `run-job-search` | Cron, every minute | Process queued `job_search_runs`: query, score, create matches |
| `lookup-contacts` | Cron, every minute | Look up contacts for pending companies; set job routes |
| `prepare-application` | Cron, every minute | Tailor resume and cover letter for `preparing` applications |
| `send-outreach` | Cron, every 5 minutes | Send due approved messages within caps |
| `schedule-followups` (V1.1) | Cron, hourly | Create follow-up drafts after N days without a marked reply |
| `expire-data` (V1.1) | Cron, daily | Retention cleanup |

Rules: functions use the service role key, validate every input, are idempotent, claim rows with `FOR UPDATE SKIP LOCKED`, process small batches, and write a summary log. A row stuck in a processing state longer than a timeout is returned to its queued state or marked failed.

## 10. Security model (summary)

Full policies are in `DATABASE.md`.

- RLS enabled on every table. Default deny. One role: user.
- Users access only rows where `user_id = auth.uid()`. Shared reference tables (`jobs`, `companies`) are read-only for authenticated users.
- The service role key is used only in Edge Functions, the worker and server-only modules (`lib/supabase/admin.ts`), never in client components.
- The storage bucket `documents` is private; access uses signed URLs with short expiry.
- Gmail refresh tokens are encrypted at rest. Secrets live in environment variables only.
- All inputs validated with Zod on the server. Output is rendered as text, never as raw HTML (job descriptions, resumes, LinkedIn data and AI output are untrusted).
- Rate limits on auth, ATS check, draft generation, job search refresh and the opt-out endpoint.
- Logs never contain resume text, email bodies, tokens or full email addresses.

## 11. Environment variables

Documented in `.env.example`. Never commit real values.

```
NEXT_PUBLIC_APP_URL=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=            # server, Edge Functions and worker only
GROQ_API_KEY=
GROQ_MODEL=                           # model name kept in env, not code
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_GMAIL_REDIRECT_URI=
TOKEN_ENCRYPTION_KEY=                 # 32-byte base64 key for AES-256-GCM
EMAIL_FINDER_PROVIDER=mock            # mock | <provider id>
EMAIL_FINDER_API_KEY=
JOB_SOURCES_ENABLED=                  # comma-separated adapter ids (APIs and public ATS endpoints)
SCRAPER_SOURCES_ENABLED=              # empty by default; see Section 8
LINKEDIN_PROFILE_FETCH=disabled       # disabled | provider | worker (gated; see Section 8)
LINKEDIN_PROVIDER_API_KEY=
```

## 12. Hosting and portability

Decision (D-055, 2026-12-15): Next.js on Vercel (Hobby plan), with the current Supabase project for data, Edge Functions and Cron; scraper worker host TBD. Plan limits and the deploy runbook are in `docs/Deployment.md`.

Constraints that keep both options open:
- Do not use Vercel-only features (Vercel Cron, Vercel KV, Edge Config, `@vercel/*` packages). Scheduling belongs to Supabase Cron.
- Avoid Node-only APIs in code that may run on an edge runtime. If Cloudflare is chosen, Next.js usually runs through an adapter on Workers, which restricts some Node APIs. Verify that the parsing and PDF libraries run there; if not, move parsing and PDF generation into Edge Functions or the worker.
- Use environment variables for all configuration. No hard-coded URLs.
- Do not depend on a host-specific image optimizer.

Before a deploy, run `node scripts/check-prod-env.mjs <env file>` (names only, never values). Security headers are set in `next.config.ts`.

## 13. Observability and operations

- Structured logging through `lib/logger.ts` (level, event name, request id, user id hash). No PII.
- `job_sync_runs`, `job_search_runs` and `audit_log` record pipeline health and key actions. The founder reads them through the Supabase dashboard (no admin UI).
- Error tracking: Sentry (D-054), off until `SENTRY_DSN` (server, Edge Functions) and `NEXT_PUBLIC_SENTRY_DSN` (browser) are set. `src/instrumentation.ts` loads the SDK only with a DSN and sends unhandled request errors and every `logger.error` line; the browser SDK loads on demand (`src/lib/observability/client.ts`), so it costs visitors nothing while off. No session replay, no default PII; every event is scrubbed (`src/lib/observability/scrub.ts`: no user, IP, cookies, headers, body or query string; emails masked; console breadcrumbs dropped). Edge Functions post scrubbed events with no SDK (`src/lib/observability/envelope.ts`, `_shared/report.ts`), as error type and event name only.
- Alerts: the `ops-alerts` Edge Function (Cron every 15 minutes) posts failed background work (job names, reason codes, counts) from `ops_alert_summary()` to `ALERT_WEBHOOK_URL` (Slack or Discord), and moves the window only after a successful post.
- Logs: user ids are written as a short hash (`u_` + 8 hex); info lines use `console.info`.

## 14. Error handling (summary)

- Server Actions return `ActionResult<T>`: `{ ok: true, data }` or `{ ok: false, error: { code, message } }`. They do not throw to the client.
- Known failures use `AppError` with a stable `code`. Unknown failures are logged and shown as a generic message.
- External calls have timeouts, bounded retries with backoff for idempotent calls, and explicit handling of rate-limit responses.
- Never auto-retry an email send whose outcome is unknown.
- Details and code patterns are in `rules.md`.

## 15. Performance and limits

- Feed queries are paginated (keyset), with indexes on match score, `posted_at`, `route` and text search columns.
- Job descriptions and resumes are truncated before being sent to the LLM; prompts have token budgets.
- Limits: 5 MB per uploaded file; queries per search run; lookups per day; daily send cap and minimum spacing; refreshes per plan. All live in `config/constants.ts` and `config/plans.ts`.

## 16. Future architecture (not in V1)

- Reply and bounce detection through Gmail read access (restricted scope, annual security assessment) or another approved approach.
- Follow-up sequences, auto-send mode, saved searches and alerts.
- Dedicated worker or queue service if Supabase Cron and Edge Functions become limiting.
- WhatsApp Business chat agent for matches and approvals.
- Browser extension for autofilling application forms; proof of application.
- Embeddings with `pgvector` for semantic job matching.
- Razorpay and UPI payments; multi-currency.
- Employer-side area and talent pool.
