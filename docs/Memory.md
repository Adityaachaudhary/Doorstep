# Doorstep: Memory

Purpose: the running record of important decisions, changes, bugs and open questions, so any AI tool (Claude, Copilot or a new one) can continue the project without losing context. Read this file FIRST in every session. Update it at the end of every task.

Format rules: newest entries at the top of each log. Keep entries short and factual. Never put secrets, tokens or personal data here.

---

## 1. Project snapshot (update when it changes)

- Name: Doorstep (working name; availability not verified)
- What it is: a web app that finds jobs for a job seeker from their profile, resume and LinkedIn data, then sorts each job into **Outreach** (contact email found: AI drafts an email, user approves, sent from user's Gmail) or **Apply directly** (no contact: AI tailors resume and writes cover letter, user reviews once and applies on the employer site). One dashboard tracks both.
- Roles: one role only (user). No admin, no operator, no human in the loop.
- Audience: international (job seekers in India, F-1/OPT students targeting the US).
- Stack: Next.js (App Router, TypeScript), Supabase (Postgres, Auth, Storage, Edge Functions, Cron), Tailwind, Stripe, Gmail API (send-only), Groq LLM (temporary, behind a wrapper).
- Hosting: undecided (Cloudflare or Vercel plus Supabase). Keep code portable.
- Docs location: `/docs` (PRD, appflow, Architecture, DATABASE, rules, design, Task, ImplementationPlan, Memory). Pointer files: `CLAUDE.md`, `.github/copilot-instructions.md`.
- AI tools used: Claude and GitHub Copilot.
- Founder background: about 2 years building with Next.js and Supabase.
- Current phase: V1 scaffold generated (2026-11-29). T01 and T02 done (2026-12-03). Supabase project created and schema applied, T04 done (2026-12-04). T05 to T08 done (2026-12-07). T09 and T10 done (2026-12-08). Next: T11 (ATS resume check). Groq key deliberately not set yet (D-033): every AI step is built and tested with the mock, and live AI checks are batched for the end.
- Supabase: one hosted project "Doorstep" (ref `yqndnwjfudlndsycsmrz`, region ap-south-1 Mumbai, free plan) used for development. No local Supabase (no Docker on the founder's machine, by decision). Keys live only in `.env.local`.
- Docs version: v0.2, plus LinkedIn URL decision and scaffold notes (2026-11-29).

## 2. Decisions log

| ID | Date | Decision | Notes |
|---|---|---|---|
| D-001 | 2026-11-28 | Build one app combining outreach and application preparation | Inspired by Backdoor-style outreach and NextGenApply-style applications, but built as automated, user-controlled flows |
| D-002 | 2026-11-28 | Name: Doorstep | Chosen over Applyease (name already used by other products). Domain and trademark check still pending |
| D-003 | 2026-11-28 | Stack: Next.js + Supabase | Fastest to build; founder has experience |
| D-004 | 2026-11-28 | Stripe for payments (USD); other options documented as future | Razorpay and UPI are V2 |
| D-005 | 2026-11-28 | Pricing and limits are placeholders | `config/plans.ts` |
| D-006 | 2026-11-28 | English only for V1 | |
| D-007 | 2026-11-28 | Light and dark themes both required | Design is solid colours only, no gradients, must not look AI-generated |
| D-008 | 2026-11-28 | Design system: Schibsted Grotesk, deep green primary, brass accent, cool neutral surfaces | Full tokens in `design.md` |
| D-009 | 2026-11-28 | LLM: Groq for now, behind `LLMProvider`; model name in env | Replace later without changing features |
| D-010 | 2026-11-28 | Contact-email provider is a placeholder (mock first) | Behind `EmailFinder` interface |
| D-011 | 2026-11-28 | Hosting undecided | Keep portable; decide before T33 |
| D-012 | 2026-11-28 | Terms, Privacy and opt-out pages are part of V1 | Templates marked pending legal review |
| D-013 | 2026-11-28 | **Single role (user) only.** No admin, no operator, no human review | Replaces the earlier operator-based "managed apply" design |
| D-014 | 2026-11-28 | LinkedIn import and resume parsing are V1; job search starts only after them | |
| D-015 | 2026-11-29 | LinkedIn import starts from the profile URL the user enters; fetched through a gated `LinkedInProfileProvider` (disabled by default). Upload and paste remain as fallbacks | Founder decision. LinkedIn's open API provides only basic identity data; needs an approval and legal advice recorded in Section 4 before enabling |
| D-016 | 2026-11-28 | Jobs come from public APIs and public ATS endpoints; scraping adapters are allowed but gated | Off by default; per-source founder approval and legal advice required; separate worker |
| D-017 | 2026-11-28 | Two job categories decided by contact lookup: Outreach (valid contact found) or Apply directly | Category belongs to the job; one category per job in V1 |
| D-018 | 2026-11-28 | Apply directly: AI tailors resume and writes cover letter; user reviews once, downloads PDF, applies on employer site, marks as applied | Self-reported; no submission by Doorstep |
| D-019 | 2026-11-28 | Outreach: user approves each email; sent from user's Gmail with send-only scope | No send without per-email approval in V1 |
| D-020 | 2026-11-28 | No adding jobs by URL; all jobs come from Doorstep's own search | |
| D-021 | 2026-11-28 | One dashboard with two sections: Outreach and Applied directly | |
| D-022 | 2026-11-28 | Recruiter reply handling, delivery status and proof are later (V2) | |
| D-023 | 2026-11-28 | Manual "mark as replied" and follow-ups are V1.1 | Follow-ups are unsafe without reply tracking |
| D-024 | 2026-11-28 | PDF export of tailored resume and cover letter is V1 | Needed for applying |
| D-025 | 2026-11-28 | Filters in V1: keyword, category, location, work mode, job type, experience level, posted date, company, status, sort | PRD 7.4 |
| D-026 | 2026-11-28 | Async work uses the database as a queue plus Supabase Cron polling Edge Functions | Portable across hosts |
| D-027 | 2026-11-29 | Scraping: only data that is available, plus public APIs and the LinkedIn API where they exist | LinkedIn's open API gives sign-in data only; its jobs and talent APIs need partner approval. Scrapers stay gated (D-016) |
| D-028 | 2026-11-29 | V1 scaffold generated from the docs (Next.js 16, Tailwind 4, pnpm) | See Section 8 for what is built and what is stubbed |
| D-029 | 2026-12-04 | Development database is a hosted Supabase project (Doorstep, Mumbai region); no Docker or local Supabase | Founder decision. Work proceeds one task at a time with a founder review after each task |

| D-030 | 2026-12-07 | Work directly on `main`; no task branches; commit and push only when the founder says so | Founder instruction. Overrides the branch line in `rules.md` section 13 |
| D-032 | 2026-12-08 | Each Apply directly application keeps its own copy of the resume it was prepared from (`direct_applications.resume_snapshot`: file name, text, structured resume). Deleting or replacing a resume never fails because of applications: `resume_id` becomes null, the copy stays | Founder decision. Resolves the conflict between D-031 (new upload deletes the old resume) and the `on delete restrict` link. Migration 0011 |
| D-033 | 2026-12-08 | Groq is connected only after the app is complete. Until then AI features are built against `MockLLM`; with no key the app runs: resume reading falls back to the manual form | Founder decision. Live AI checks (structuring quality on real resumes, token use) are owed for T09 and every later AI task |
| D-031 | 2026-12-07 | Resumes in V1: one resume per user. A new upload replaces the old one: the old file and row are deleted only after the new one is checked, stored and recorded, so a rejected or failed upload keeps the current resume. The kept resume is the primary one; no "make primary" | Decided by the founder during T08 (replaces Claude's first proposal of up to 3 resumes with a switchable primary). Multiple resume versions stay V1.1 (PRD) |

Decisions the founder confirmed on 2026-11-29: D-015 (revised), D-016, D-017, D-023, D-024, one category per job.

## 3. Open questions

1. Domain, trademark and app-store check for "Doorstep".
2. Which public job APIs and ATS endpoints to use first; read their terms (needed for T12).
3. Which email-finder provider (needed for real contact lookups, T15).
4. Pricing, limits, subscription versus packs.
5. Hosting for the Next.js app and for the scraper worker.
6. Transactional email provider (V1.1).
7. Scraping: which sources, legal advice, whether to use a licensed data provider instead. No scraper may be enabled until approvals are recorded in Section 4.
8. Should every job offer both outreach and apply options (V1.1)?
9. Public ATS checker in V1 or V1.1?
10. Retention periods for contacts and inactive jobs.

## 4. Scraping approvals (empty until the founder records them)

| Source | Approved by | Date | Legal advice received | Notes |
|---|---|---|---|---|
| (none) | | | | No scraper is enabled |

## 5. Task progress log (newest first)

| Date | Task | Result | Notes |
|---|---|---|---|
| 2026-12-08 | T10 LinkedIn import, merge and search profile | Done | No new libraries: own ZIP reader (`src/lib/linkedin/zip.ts`, stored and deflate entries via the built-in `DecompressionStream`, per-file size cap) and CSV parser (`csv.ts`). `export.ts` reads only Profile, Positions, Education, Skills, Projects, Certifications and Email Addresses CSVs (never address, birth date, phones, messages or connections); a single CSV is recognised by its header row. `getLinkedInProvider` returns the disabled provider unless the mode is on AND an approved implementation is registered (registry empty); `fetchOwnLinkedInProfile` passes only the canonical form of the URL the user typed. `src/server/services/linkedin.ts` (URL, file, paste, retry, save, delete; one import per user; uploaded files are read and not stored), `src/lib/matching/merge.ts` (merged profile, conflict choices), `src/server/services/search-profile.ts` (review, confirm, refresh). `buildSearchProfile` now takes the merged profile. Resume, preferences and LinkedIn actions regenerate `search_profile` once it has been confirmed. `ResumeEditor` made generic and reused for LinkedIn. UI: onboarding step 3 (LinkedIn) and step 4 (review and conflicts), Profile > LinkedIn. `.gitattributes` marks PDF, DOCX, ZIP, PNG and `tests/fixtures/**` as binary. Fixtures in `tests/fixtures/linkedin/` (fictional). Live check on a production build, 26 of 26: invalid link refused, valid link explained as not available and saved in canonical form, export imported with no private files read, editor shown, file not stored, conflicts listed, confirm refused until answered, choices and search profile saved with the chosen title, paste replaces the import and regenerates the search profile, PDF text extracted, remove deletes import and link, 360 px dark no overflow, no console errors, no profile content or links in server logs. Migration 0012 applied to the hosted project. 18 new tests (148 total), typecheck, lint, build pass. Queueing the first `job_search_runs` after step 4 is left to T14 |
| 2026-12-08 | T09 Document parsing | Done | Libraries approved by the founder: `unpdf` 3.0.0 (PDF) and `mammoth` 1.13.1 (DOCX). `src/lib/documents/parse.ts` (text extraction, normalisation, no-text detection), `resume-structure.ts` (email and phone redacted before the model and filled by code, null-tolerant cleanup, honesty check flags employers, titles and schools not in the text), `structure.ts` (prompt `resume.structure@v1` via `LLMProvider`, one repair then AI_FAILED), `src/server/services/resume-parsing.ts` (read, paste, save; reading states unread, needs_text, manual, ai_failed, ready), three Server Actions, `ResumeDetails` panel and `ResumeEditor` (contact, summary, experience, education, skills, projects, certifications) on onboarding step 2 ("Save and continue" to step 3) and Profile > Resume. Seven fictional sample resumes in `tests/fixtures/resumes/` (one- and two-page PDF, accented PDF, scanned PDF without text, paragraph DOCX, table-layout DOCX, empty DOCX). Live check on a production build, 20 of 20: PDF text stored, no key gives the manual form, save and continue stores structured data, bullets and skills, saved data reloads, over-long field refused, scanned PDF offers paste, short paste blocked, pasted text stored, replace keeps one row, DOCX table text read, Profile tab saves, 360 px dark no overflow, no console errors, no resume text in server logs. Found and fixed: duplicate HTML ids between section headings and fields; log field `resumeId` was hidden by the logger redaction rule (matches "resume"), renamed `docId` (also in T08 code). Migration 0011 applied to the hosted project; its live rollback check was declined, so it is checked by code review and must get a live check in T18. 19 new tests (130 total), typecheck, lint, build pass |
| 2026-12-07 | T08 Resume upload | Done | No migration needed: `resumes`, its RLS and the private `documents` bucket with owner-only storage policies already existed (0003, 0007). Added `src/lib/documents/file-type.ts` (type by content: PDF header in the first 1024 bytes; DOCX is a ZIP holding `[Content_Types].xml` and `word/document.xml`; ZIP checked first so an archive cannot pass as PDF; safe storage names), `src/server/services/resumes.ts` and `src/server/actions/resumes.ts` (upload that replaces the old resume, delete, 60 s signed download), resume list and upload UI on onboarding step 2 and Profile > Resume. All storage calls use the user's session, so storage policies apply on top of the code's own folder check. Server Action body limit raised to 6 MB in `next.config.ts` (default 1 MB would block 5 MB uploads). Live check with two throwaway users (deleted with their files): renamed text file refused by the server, over 5 MB refused, PDF and DOCX detected, 4.9 MB accepted, a second upload replaces the first (old row and stored file gone, new one primary, one folder left in storage), a rejected upload keeps the current resume, download bytes match, delete removes the row and file and returns to the upload state; user B cannot list, download, sign, upload into, delete or change user A's files or rows; users cannot write `generated/`; signed-out and public URLs refused. 10 new tests (111 total), typecheck, lint, build pass |
| 2026-12-07 | T07 Onboarding step 1: preferences | Done | New pure `src/lib/onboarding.ts` (`getOnboardingStatus`) and `src/server/services/onboarding.ts`, used by the onboarding page (stepper, and `/onboarding` without a step opens the next unfinished step) and the dashboard checklist (missing items as links). Step 1 is complete with roles, locations and experience level; work mode and job type are optional and empty means any (matching already treats them so). Action deduplicates tags ignoring case and spacing, stores blank work authorization as null, and reports a missing profile row instead of silently saving nothing. Form: per-tag errors shown, hints, "(optional)" labels, separate "Save preferences" label on Profile, "done" text for screen readers on the stepper. Live check with a throwaway user (deleted): empty-form errors, overlong tag error, save and values in the database, trimmed and cleared work authorization, resume at step 2, values prefilled, Profile save, checklist 4 then 3 items, 360 px dark, no console errors. 13 new tests (101 total), typecheck, lint, build pass |
| 2026-12-07 | T06 AI provider wrapper | Done (live Groq call pending) | `GroqProvider` now takes its model from configuration, retries HTTP 429 and 5xx with exponential backoff (500, 1000 ms; 3 tries), does not retry timeouts or 4xx, enforces a 45 s timeout that also aborts the request, treats an empty answer as `AI_FAILED`, and logs purpose, model, attempts, latency and token usage without content. `generateJson` logs attempts and validity. Added `src/lib/ai/retry.ts`, `src/lib/ai/prompts/shared.ts` and `server-only` on `groq.ts` and `index.ts`. 17 new tests (88 total), typecheck, lint and build pass. Not run against Groq: `.env.local` has no key and `GROQ_MODEL` holds only a comment |
| 2026-12-07 | T05 App shell | Done | Notifications bell now lists the 10 latest rows from `notifications` (RLS, own rows only) with unread count in its label; stored links are kept only if they are same-site paths (`safeNextPath`); a failed query shows an empty bell instead of breaking the page. Mobile nav moved to the Drawer primitive. Added skip link to main content and the logo in the top bar below `lg`. Live check with a throwaway user (deleted after): 62 of 62 passed at 1280 and 360 px in light and dark (sizes 248/56 px, active item, drawer navigation to every page and Escape, skip link, bell list, off-site link dropped, no overflow, no console errors). 71 unit tests, typecheck, lint and build pass |
| 2026-12-04 | T04 Authentication | Done | Live check on the hosted project, 18 of 18 passed: protected-route redirect with return page, wrong-password error, login to next page, sign-up trigger rows, signed-in users kept off auth pages, session after reload, log out, expired reset page, recovery link on a second browser, password mismatch, new password saved, old password rejected, bad callback link, login rate limit, no console errors. Added `/reset-password` page and `updatePasswordAction`, `token_hash` support in `/auth/callback`, `emailVerified` on `SessionUser`, "Log out" wording; 63 unit tests pass |
| 2026-12-04 | Google sign-in wiring | Code done, waiting on founder | Google button now returns users to the page they came from (login: `next` or /dashboard; sign-up: /onboarding), rate limited, failure logged without PII. Provider is still disabled in Supabase until the founder adds the Google OAuth client |
| 2026-12-04 | Supabase project setup | Done | Project created; migrations 0001 to 0010 applied; dev seed loaded (12 jobs, 6 Outreach, 6 Apply directly); live two-user RLS test passed; security advisor clean except intended service-only tables; `.env.local` has URL and publishable key |
| 2026-12-03 | T02 UI primitives | Done | Added Radio, Drawer, File drop; fixed cn() class merging, Apply directly badge tone, link button padding, disabled checkbox and switch, StatGroup markup, focus rings on tag input and tab panels; /dev/ui checked in Chromium in both themes (no console errors, 78 tab stops with visible focus, dialog focus trap and Escape, no overflow at 360 px, no gradients or panel shadows); 60 tests pass |
| 2026-12-03 | T01 Design tokens, fonts and theme | Done | WCAG contrast check of every text and control pair in both themes; 6 hex values adjusted; lint, typecheck and 57 tests pass |
| 2026-11-29 | V1 scaffold generated | Done | Next.js 16 project, migrations tested on embedded Postgres, 57 unit tests, typecheck, lint and build pass (build checked with the Google font mocked, see notes) |
| 2026-11-28 | Docs v0.2 written | Done | PRD, appflow, Architecture, DATABASE, rules, design, Task, ImplementationPlan, Memory, pointer files |

## 6. Bugs and issues (newest first)

| Date | Issue | Cause | Fix | Status |
|---|---|---|---|---|
| 2026-12-07 | Saved experience level and work authorization showed empty until the page hydrated | The form relied on React Hook Form to fill uncontrolled fields after load | `defaultValue` on the select and input, so the server HTML has the saved values | Fixed |
| 2026-12-07 | Dev server kept running after the task was stopped | Stopping the background `pnpm dev` ends only the wrapper; the Next.js child keeps port 3000 | Stop it with `taskkill /PID <pid> /F /T` (find the pid with `netstat -ano`, port 3000) | Note |
| 2026-12-07 | AI token usage was never logged | The logger redacts any field whose name contains "token", so `totalTokens` was always `[redacted]` | Usage fields are named `usagePrompt`, `usageCompletion`, `usageTotal`; a test checks the number appears | Fixed |
| 2026-12-07 | `GROQ_MODEL` in `.env.local` is only the comment copied from `.env.example` | `.env.example` had a same-line comment on `GROQ_MODEL` | Comment moved to its own line in `.env.example`; the founder needs to set both Groq values | Open (founder) |
| 2026-12-04 | Hydration mismatch warning on `<body>` after login | Browser extensions (Grammarly, Liner) add `data-*` attributes to `<body>` before React hydrates | `suppressHydrationWarning` on `<body>` in `src/app/layout.tsx` (one level only; children still checked) | Fixed |
| 2026-12-04 | `anon` had all privileges on the `user_feed` view on hosted Supabase | Supabase default privileges grant new objects to `anon` and `authenticated`; 0007 revoked table grants but the view was created later in 0009. The embedded-Postgres test has no such defaults, so it could not catch this | Migration 0010 revokes them, removes the default privileges and pins function `search_path` | Fixed |
| 2026-12-03 | Text colour lost on primary and destructive buttons (and badges lost the caption size) | `tailwind-merge` read the custom type-scale classes (`text-body-sm`, `text-caption`, ...) as text colours and removed the real colour class | Registered the type scale as a font-size group in `cn()` (`src/lib/utils.ts`), unit test in `tests/unit/utils.test.ts` | Fixed |
| 2026-12-03 | `/dev/ui` colour swatches were empty | Tailwind 4 `@theme inline` does not emit `--color-*` variables | Swatches read the `globals.css` variables directly | Fixed |

## 7. Changes to the plan or schema (newest first)

| Date | Change | Reason | Files affected |
|---|---|---|---|
| 2026-12-08 | Migration 0012: `candidate_profiles.profile_choices` jsonb (answers to resume-versus-LinkedIn conflicts, service-written). `buildSearchProfile({preferences, profile})` takes the merged profile instead of the resume. Added `LINKEDIN_IMPORT` constants | T10 | supabase/migrations/0012_profile_choices.sql, DATABASE.md, constants.ts, src/lib/matching/search-profile.ts |
| 2026-12-08 | Migration 0011: `direct_applications.resume_snapshot` jsonb, `resume_id` nullable with `on delete set null`, `create_direct_application` stores the snapshot. Added `RESUME_PARSING` constants; dependencies `unpdf`, `mammoth` | D-032, T09 | supabase/migrations/0011_application_resume_snapshot.sql, scripts/test-migrations.py, DATABASE.md, constants.ts, package.json |
| 2026-12-07 | Added `RESUMES` (list limit, 60 s signed links, 100-character file names; one resume per user, D-031) to `src/config/constants.ts`; `experimental.serverActions.bodySizeLimit = "6mb"` in `next.config.ts` (core Next.js setting, not host-specific) | T08 | constants.ts, next.config.ts |
| 2026-12-07 | Added `PREFERENCES` limits (15 tags, 80 characters per tag, 120 for work authorization) to `src/config/constants.ts`; `DashboardData` now carries `onboarding` (status) instead of `hasResume` and `hasPreferences` | T07 | constants.ts, services/dashboard.ts |
| 2026-12-07 | Added `AI` budgets to `src/config/constants.ts`; `LLMProvider` inputs gained an optional `purpose` label (logs only, compatible with the Architecture.md contract); Vitest aliases `server-only` to an empty stub | T06 | constants.ts, src/lib/ai, vitest.config.mts |
| 2026-12-07 | Added `NOTIFICATIONS.bellLimit` (10) to `src/config/constants.ts`; new `src/server/services/notifications.ts` | T05 bell reads the notifications table | constants.ts, services |
| 2026-12-04 | Added migration 0010 (privilege hardening); `seed_dev_matches` pins `search_path` | Found when applying to hosted Supabase | supabase/migrations/0010_harden_privileges.sql, supabase/seed.sql, DATABASE.md |
| 2026-12-03 | Token hex values changed to pass WCAG AA: light `--border-strong` #B8C1C7 to #83898D, `--text-subtle` #7A8784 to #677270, `--accent` #9A6B00 to #8E6300, `--success` #2E7D4F to #2C774B; dark `--border-strong` #435054 to #6A7477, `--text-subtle` #7C8987 to #7D8A88 | design.md says adjust hex values, not rules, when a pair fails | design.md, globals.css |
| 2026-11-29 | Scaffold: added `user_feed` view (0009), `processing_started_at` and `contact_lookup_claimed_at` columns, column-level privileges, service-role-only functions, approval check constraint | Needed to implement the feed, queue claiming and forged-status protection | DATABASE.md, migrations |
| 2026-11-29 | LinkedIn import now starts from the profile URL through a gated provider; upload and paste are fallbacks | Founder decision | PRD, Architecture, appflow, rules, Task T10 |
| 2026-11-28 | v0.2: removed admin and operator; added LinkedIn import (V1), two job categories, appflow and implementation plan; removed URL job entry; moved follow-ups and replies later | Founder revision | All docs |

## 8. Technical notes (fill in as you build)

- Versions at scaffold time: Next.js 16.4.6 (`proxy.ts` replaces `middleware.ts`), React 19.3.1, Tailwind CSS 4, Zod 4, TypeScript 5.9.3 and ESLint 9.39.5 (pinned: the newest TypeScript 7 and ESLint 10 did not match Next 16's peer ranges), pnpm 12, Node 22.
- Fonts: `next/font/google` downloads Schibsted Grotesk at build time, so `pnpm build` needs internet. In the build sandbox the default Turbopack build could not download it; the build was verified with `next build --webpack` and a mocked font response, and a Turbopack build without the font compiled successfully.
- Theme: `next-themes` (local storage, no flash) instead of a cookie.
- Rate limiter (`src/lib/rate-limit.ts`) is per instance and in memory. Replace with a shared store in T31.
- Jobs feed uses offset pagination for now; move to keyset in T16 if feeds grow.
- Limits live in `src/config/plans.ts` only; database functions are service-role only and Server Actions check limits first.
- Parsing libraries chosen (T09): `unpdf` 3.0.0 for PDF (no dependencies, bundles a serverless PDF.js build; runs on Node, Vercel and Cloudflare Workers; reads at most 10 pages) and `mammoth` 1.13.1 for DOCX (pure JavaScript; uses `Buffer`, so Cloudflare needs `nodejs_compat`). LinkedIn exports (T10) use Doorstep's own small ZIP reader and CSV parser, so no library was added. The embedded-Postgres migration test (`scripts/test-migrations.py`) cannot run on the founder's Windows machine (`pgserver` has no Windows build); it has new checks for 0011 that run on Linux or CI.
- PDF library chosen (T18): (not yet)
- Job sources enabled (T12): (not yet)
- Email-finder provider (T15): mock
- Gmail verification status (T20): (not started)
- LinkedIn profile provider (T10): interface and `disabled` implementation only; no approval recorded in Section 4
- Supabase checks (2026-12-04), run on the live project inside a rolled-back transaction: sign-up trigger creates `profiles` and `candidate_profiles`; user A sees own 12 matches, feed and 6 related contacts, can rename self, cannot set `plan`, call service functions, insert jobs, read `suppression_list` or the Gmail token column; user B sees none of A's matches, feed or contacts and changes 0 of A's rows; `anon` cannot read `jobs` or `user_feed`. Security advisor: only INFO "RLS enabled, no policy" on `audit_log`, `job_sync_runs`, `optout_tokens`, `suppression_list`, `webhook_events` (intended: service role only).
- `scripts/test-migrations.py` cannot run on the founder's machine: `pgserver` has no build for Python 3.15 on Windows. Use the live project checks above, or run the script in CI or with Python 3.12.
- The dev server runs on port 3000 (`NEXT_PUBLIC_APP_URL=http://localhost:3000`). An earlier note said 3001; the process on 3000 was Doorstep's own dev server.
- Auth email links: `/auth/callback` accepts both `?code=` (PKCE: works only in the browser that asked for the email) and `?token_hash=&type=` (works on any device). To use the second, set the Supabase email templates (Authentication > Emails) to link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=<type>&next=<page>`: Confirm signup `type=signup&next=/onboarding`, Reset password `type=recovery&next=/reset-password`, Magic link `type=magiclink&next=/dashboard`, Change email `type=email_change&next=/settings`. Until then the default templates (PKCE) keep working on the same browser.
- `.env.local` values must not have a comment on the same line; tools other than Next.js read the comment as part of the value.
- Google sign-in (AUTH-02): Supabase hosts the OAuth flow. Google Cloud OAuth client (Web) redirect URI is `https://yqndnwjfudlndsycsmrz.supabase.co/auth/v1/callback`; the client ID and secret go in Supabase Authentication > Providers > Google, not in `.env.local`. Supabase redirect allow list needs `http://localhost:3000/**` because the callback carries `?next=`. The same Google Cloud project is reused for Gmail send in T20 (separate flow, `GOOGLE_CLIENT_*` env vars).
- UI primitives (T02): Select and Radio are native elements styled to the tokens (keyboard and form behaviour for free, no new library). Drawer is built on the Radix dialog already in use. File drop wraps a real file input; its type and size check is early feedback only, the server must check content (T08). Toasts keep `--shadow-popover` because they float over content like popovers. `src/components/layout/mobile-nav.tsx` uses the Drawer primitive since T05. Playwright Chromium is installed locally for browser checks.
- Contrast check results (T01, 2026-12-03): before fixes, light accent on accent-soft 3.98, light success on success-soft 4.18, `--border-strong` input boundaries 1.67 to 2.11 (need 3:1), placeholders 3.73 (light) and 4.45 (dark). After fixes every body, muted, link, badge, button and focus pair is at least 4.5:1 (text) or 3:1 (boundaries) in both themes. Only disabled text on `--surface-muted` stays under 4.5 (4.23 light, 4.03 dark), which WCAG exempts. Destructive button uses `--on-primary` text: 6.54 light, 7.21 dark. Exception to "no hex outside globals.css": `viewport.themeColor` in `src/app/layout.tsx` (browser chrome meta tag cannot read CSS variables).
- App shell (T05): the design.md 5.1 wireframe shows the page title in the top bar; it is not repeated there because every page already has its H1 in the page header. Marking notifications as read (and any unread styling beyond bold title and a dot on the bell) belongs to T24. Live UI checks can use a throwaway user created with the service role key (`auth.admin.createUser` with `email_confirm: true`) and deleted afterwards; its rows cascade.
- AI wrapper (T06): every feature prompt goes in its own file under `src/lib/ai/prompts/` as a `VersionedPrompt` (id, version, system, build). Wrap resumes, job descriptions, LinkedIn data and web text with `untrustedBlock(name, text, maxChars)` (truncates and stops the text closing the block), add `UNTRUSTED_DATA_RULES` and, when writing about the candidate, `HONESTY_RULES` to the system prompt, and pass `promptPurpose(prompt)` as `purpose`. Get the provider with `getLLM()` (server only); tests use `MockLLM` or `GroqProvider` with a fake `create`. Timeouts are not retried, so a slow model costs at most 45 s per call.
- Resumes (T08): stored at `{user_id}/resume/{resume_id}/{safe-name}.{pdf|docx}`; the display name is kept separately in `original_filename`. Deleting removes the file first, then the row, so a failure never leaves a hidden copy. One resume per user (D-031): `uploadResume` inserts the new row as not primary (the partial unique index allows one primary per user), removes every older resume, then marks the new one primary. If removing an old one fails, the new one stays not primary, the old one stays listed (the list shows up to `RESUMES.listLimit` rows) and the user can delete it; the next upload tries again. Users can technically write any `file_path` text into their own `resumes` row (column privileges allow it), so services refuse rows whose path is outside `{user_id}/resume/` before asking Storage; Storage policies would refuse anyway. Parsing (`parsed_text`, `structured`) is T09.
- Cost per active user estimate (T32): (not yet)

## 9. How to resume in a new AI tool or session

1. Paste this prompt:
   ```
   Read docs/Memory.md, docs/rules.md, docs/PRD.md, docs/appflow.md, docs/Architecture.md,
   docs/DATABASE.md, docs/design.md, docs/Task.md in that order. Summarize the project in 10 lines
   and tell me the next unticked task. Do not write code until I confirm.
   ```
2. Check Section 1 (current phase) and Section 5 (last tasks).
3. Give the tool one task at a time.
4. At the end of every task, update Sections 1, 5, 6, 7 and 8.
