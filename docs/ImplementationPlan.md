# Doorstep: Implementation Plan

- Status: Draft v0.2 (2026-11-28)
- Purpose: explain what changed from the first plan, and the order in which V1 is built, with the decisions and checks needed along the way.
- Read with: `PRD.md` (what), `appflow.md` (flows), `Task.md` (the actual task list for AI tools), `Architecture.md`, `DATABASE.md`.
- Size labels are rough guesses for one developer working with AI tools: S = up to half a day, M = 1 to 2 days, L = 3 to 5 days.

---

## 1. Changes made in v0.2 (what the founder asked for, and where it landed)

| # | Requested change | What changed in the docs |
|---|---|---|
| 1 | Only the user role. No admin or operator. | Removed the admin role, `is_admin()`, operator console, operator queue, capacity cap, `application_requests`, proof bucket. RLS now has one role. Founder uses the Supabase dashboard. |
| 2 | User completes the profile (location, roles, experience, optional work authorization). | PROF-01 and PROF-02 kept in V1; onboarding step 1 defined in `appflow.md`. |
| 3 | User imports LinkedIn and uploads a resume; these drive the job search. | LinkedIn import and resume parsing are both V1 (LIN-01, LIN-03, RES-01, RES-02). A merged candidate profile and a search profile are generated. Job search starts only after they exist. |
| 4 | Jobs come from public APIs and scraping of job sites including LinkedIn. | Public APIs and public ATS endpoints are the base (V1). Scraping is V1 but isolated in a separate gated worker, off by default, with legal review and founder approval per source. See PRD Section 12 and Architecture Section 8. |
| 5 | Two categories. Outreach: contacts found, AI drafts email, user approves. Apply directly: no contact found, AI tailors resume, cover letter written by the platform, user reviews once and applies. No human operator. | New `jobs.route` (outreach or direct_apply) set by an automatic contact lookup. New `direct_applications` flow and statuses. "Managed apply" renamed to "Apply directly". |
| 6 | One dashboard with two separate categories (Applied directly, Outreach). Filters while searching. Replies, email status and proof later. | Dashboard defined with two sections. Filter list defined (PRD 7.4). Replies, delivery status, proof moved to later tiers. Manual "mark as replied" and follow-ups moved to V1.1 (needs reply tracking first). |
| 7 | LinkedIn import and resume parsing in V1, not V2. Then search for jobs using public APIs. | Done (see row 3). Job source adapters and APIs are built after profile import (Phase 3). |
| 8 | No adding jobs by URL. | Removed JOB-06 "paste URL" and the `user_url` source. No path for user-added jobs exists in the schema. |
| 9 | Add `appflow.md` and an implementation plan; update PRD, Task, Architecture and schema. | Both files added; all other docs rewritten. |

Decisions I made to fill gaps (please confirm or change):
1. **LinkedIn import starts from the profile URL the user enters** (your decision of 2026-11-29). Fetching goes through a gated `LinkedInProfileProvider`, disabled by default, because LinkedIn's open API returns only name, email and photo and automated access breaches LinkedIn's terms. It can be backed by a licensed data provider or an approved scraper. Upload (profile PDF, data export) and paste remain as fallbacks, since public profile pages show limited data.
2. **Contact lookup decides the category.** A job is Outreach if a valid contact email is found for the company, otherwise Apply directly.
3. **Follow-ups and "mark as replied" are V1.1**, because without reply tracking a follow-up could go to someone who already replied.
4. **"Mark as applied" is self-reported**, since Doorstep does not submit applications and proof comes later.
5. **Each job has one category in V1** (strict split). Offering both options is V1.1, pending your decision.
6. **PDF export of the tailored resume and cover letter is V1**, because the user needs files to apply with.

## 2. Build strategy

1. **Vertical slices.** Each task delivers something that works end to end (database, server logic, UI), then the next task builds on it.
2. **Foundation first.** Tokens, UI primitives, auth, database baseline and the AI wrapper come before features.
3. **Profile before jobs.** The job search needs a merged profile; do not build the feed before onboarding works.
4. **Jobs before categories before actions.** Ingestion, matching, contact lookup and routing come before Apply directly and Outreach.
5. **Safe sending last among core features.** Gmail connection and sending are built only after drafting and review are solid.
6. **Gated work is isolated.** Scraping is built last and can be skipped or removed without breaking V1.
7. **One task at a time** with the AI tools, each ending with tests and a `Memory.md` update.

## 3. Phases

| Phase | Tasks | Goal | Exit check |
|---|---|---|---|
| 0. Setup | T00 to T02 | Repo, tokens, theme, UI primitives | App runs; `/dev/ui` page shows all primitives in light and dark |
| 1. Foundation | T03 to T05 | Database baseline, auth, app shell | Sign up, log in, see an empty shell; RLS on baseline tables |
| 2. Profile and documents | T06 to T11 | AI wrapper, preferences, resume, LinkedIn import, merged profile, ATS check | A user ends onboarding with a saved search profile |
| 3. Jobs and categories | T12 to T17 | Sources, ingestion, per-user search, scoring, contact lookup, feed with filters, job detail | A new user sees matched jobs split into Outreach and Apply directly |
| 4. Apply directly | T18 to T19 | Tailoring, validation, PDFs, review screen, mark applied | A user prepares, reviews, downloads and marks an application |
| 5. Outreach | T20 to T23 | Gmail connect, drafting, sending engine, opt-out | A user approves an email and it sends from their Gmail |
| 6. Dashboard | T24 | Two-section dashboard, notifications, activity | Counts and lists match the data |
| 7. Billing | T25 | Stripe, plans, limits | Test-mode checkout changes limits |
| 8. Account, legal, marketing | T26 to T28 | Settings, export and delete, legal pages, landing, pricing | Public site and legal pages live |
| 9. Scraping (gated) | T29 to T30 | Worker foundation and first approved adapters | Only starts after the founder's recorded decision |
| 10. Hardening and launch | T31 to T33 | RLS tests, accessibility, e2e, monitoring, deployment | Launch criteria in Section 6 met |

Order note: Gmail app verification (needed for real users to connect Gmail) takes time. Start the Google verification process during T20 and keep building meanwhile.

## 4. Dependency map

```mermaid
flowchart TD
    T00 --> T01 --> T02
    T00 --> T03 --> T04 --> T05
    T02 --> T05
    T03 --> T06
    T05 --> T07
    T06 --> T09
    T07 --> T08 --> T09 --> T10
    T09 --> T11
    T10 --> T14
    T03 --> T12 --> T13
    T12 --> T14
    T14 --> T15 --> T16 --> T17
    T09 --> T18
    T17 --> T18 --> T19
    T15 --> T21
    T05 --> T20
    T20 --> T21 --> T22 --> T23
    T19 --> T24
    T23 --> T24
    T24 --> T25
    T05 --> T26
    T02 --> T27 --> T28
    T25 --> T31
    T26 --> T31
    T14 --> T29 --> T30
    T30 --> T31
    T28 --> T31 --> T32 --> T33
```

## 5. Decisions and checks needed, and when

| Decision or action | Needed before | Default for now |
|---|---|---|
| Confirm the decisions in Section 1 | T07 | As listed above |
| Name check (domain, trademark, app stores for "Doorstep") | T28 (public site) | Unverified |
| Create Supabase project, Groq key, Stripe test account | T03, T06, T25 | Use local Supabase and a Groq dev key |
| Choose first job sources and read their terms | T12 | Evaluate public ATS endpoints and one or two aggregator APIs |
| Choose email-finder provider | T15 (real provider; mock until then) | Mock provider |
| Google Cloud project, OAuth consent screen, start Gmail verification | T20 | Testing mode with test users |
| Pricing and limits | T25 | Placeholders in `config/plans.ts` |
| Transactional email provider | V1.1 | None |
| Hosting for the Next.js app (Cloudflare or Vercel) and worker host | T33 (decide earlier if a library needs it) | Undecided |
| Scraping approval per source, legal advice | T29, T30 | No scraper enabled |
| Legal review of Terms, Privacy, opt-out text | T33 | Templates marked pending review |

## 6. V1 launch criteria

1. All V1 tasks T00 to T28 and T31 to T33 are complete. T29 and T30 are complete only if scraping was approved.
2. A new user can complete onboarding, get matched jobs, prepare an application, and send an approved outreach email without help.
3. RLS tests pass for every table (a second user cannot read or change the first user's data).
4. No email can be sent without explicit approval, to a suppressed address, over the daily cap, or twice.
5. Gmail send-scope verification is approved by Google (or launch is limited to listed test users).
6. Terms, Privacy and opt-out pages are live and reviewed by a lawyer.
7. Stripe live mode works with webhooks verified.
8. Light and dark themes pass the `design.md` checks; accessibility checks pass.
9. Error tracking and log review are in place.
10. Scraping is either approved, documented and isolated, or off.

## 7. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Scraping (especially LinkedIn) is blocked or challenged | Job coverage drops; legal exposure | Build API and ATS sources first; scrapers gated, isolated, replaceable; legal advice; licensed data provider as fallback |
| Few valid contacts found, so most jobs are Apply directly | Outreach value is weak | Choose the provider by measured hit rate; cache; show category honestly; tune role hints |
| Email-finder and LLM costs grow | Margins shrink | Daily lookup cap, caching, plan limits, truncated prompts, cheap model for structuring |
| Gmail verification delays | Cannot onboard real users to outreach | Start at T20; keep launch option "test users only" |
| AI fabricates resume content | Trust and harm | Validation step, flags, user approval, prompts that use only source data |
| Poor quality or spammy emails harm sender reputation | User harm, complaints | Caps, spacing, short specific drafts, opt-out, suppression, no auto-send in V1 |
| LinkedIn data import friction (users must download a PDF) | Drop-off in onboarding | Clear instructions, paste option, make LinkedIn optional but recommended |
| Duplicate and stale jobs | Poor feed quality | Dedupe hash, expiry handling, stale detection later |
| Hosting choice breaks a library | Rework | Keep code portable; test PDF and parsing libraries early (T09, T18) |
| Solo capacity | Delays | Small tasks, strict scope, gated extras |

## 8. After V1 (suggested order)

1. V1.1: manual mark as replied, one follow-up, do-not-contact, saved searches and alerts, multiple resume versions, DOCX export, public ATS checker, optional both-options per job, notification emails.
2. V2: recruiter reply handling and delivery status (Gmail read access and security assessment), proof of application, answer memory, extension, visa sponsorship filter, startup signals, Razorpay and UPI.
3. V3: WhatsApp agent, referrals, employer side.

## 9. Working agreement with Claude and Copilot

Give the AI one task at a time. Use this prompt:

```
Read docs/Memory.md, docs/rules.md, docs/PRD.md, docs/appflow.md, docs/Architecture.md,
docs/DATABASE.md, docs/design.md, and docs/Task.md in that order.
Then do task T__ only. Follow the acceptance criteria. Do not start other tasks.
When finished: run type check, lint and tests; tick the task in docs/Task.md;
add decisions, bugs and notable changes to docs/Memory.md.
If anything is unclear or conflicts with the docs, ask me before coding.
```

If switching to another AI tool, paste the same prompt; `Memory.md` carries the context.
