# Doorstep: Product Requirements Document (PRD)

- Status: Draft v0.2 (2026-11-28). Replaces v0.1.
- Owner: Founder (solo builder)
- Readers: the founder, and AI coding tools (Claude, GitHub Copilot)
- Companion docs: `appflow.md`, `Architecture.md`, `DATABASE.md`, `rules.md`, `design.md`, `Task.md`, `ImplementationPlan.md`, `Memory.md`
- How to read this file: Section 6 lists EVERY planned feature, including future ones, each with a tier. Section 7 describes only the V1 core features that are built first. Never build a feature from a later tier unless `Task.md` says so.

---

## 1. What Doorstep is

Doorstep is a web application that finds jobs for a job seeker and helps them go after each job in the best available way. There is **one role: the user**. There are no admins, operators or human reviewers inside the product. Everything is automated, and the user stays in control of every action that leaves the platform.

The user:
1. Completes a profile (preferences, optional work authorization).
2. Imports their LinkedIn profile and uploads their resume.
3. Gets fresh jobs matched to their profile. Doorstep searches public job APIs and, where the founder approves it, public job sites.
4. Sees every job placed into one of two categories:
   - **Outreach.** Doorstep found a contact email at the company. It drafts a personalized email. The user approves it, and it is sent from the user's own Gmail.
   - **Apply directly.** No contact was found. Doorstep tailors the resume and writes a cover letter. The user reviews them once, then applies on the employer's site.
5. Tracks everything on one dashboard, separated into "Outreach" and "Applied directly".

Working name: **Doorstep**. (Domain and trademark availability are NOT yet checked. See `Memory.md`, open questions.)

One-line pitch: *We find the jobs that fit you, then either put your email in front of the right person or prepare your application, and you stay in control.*

Terminology note: earlier drafts called the second category "managed apply" and assumed a human operator. That is removed. The category is now **Apply directly**, and the user submits the application themselves.

## 2. The problem

- Most applications to posted jobs disappear into applicant tracking systems with no reply. Generic mass applying does not work.
- Direct contact with a founder or hiring manager gets better replies, but finding the right person, a valid email, and writing a good message for every job is slow manual work.
- Tailoring a resume and writing a cover letter for each job takes time most people do not have.
- Searching many job sites separately, and remembering what you did where, is scattered and tiring.
- International students (for example F-1/OPT) and job seekers in India have extra friction: unclear which companies hire them and little structured help.
- Existing tools do one piece each (matching, autofill, bulk apply, or human help). Users stitch several tools together and still lack one place showing what they did for each job.

## 3. Target users

### 3.1 The only role: job seeker (international audience)
- **Job seekers in India**, early to mid career, applying to startups and tech companies in India and abroad.
- **F-1/OPT and other international students** targeting roles in the US.
- Common traits: comfortable with web apps and Gmail, short on time, want better results than mass applying, price sensitive.

### 3.2 Not targeted in V1
- Employers and recruiters (employer-side features are a future tier).
- Executive or highly specialised searches that need personal coaching.

### 3.3 No internal roles
There is no admin or operator role in the application. The founder manages the service through the Supabase dashboard and logs. If an internal tool is needed later, it is a separate decision.

## 4. Goals and non-goals

### Goals (V1)
1. A new user goes from sign-up to seeing matched jobs in under 15 minutes, with no manual job entry.
2. A user can prepare an application (tailored resume plus cover letter) for any "Apply directly" job in a few minutes and apply on the employer site.
3. A user can send an approved, personalized outreach email for any "Outreach" job.
4. One dashboard shows every job the user acted on, in the two categories.
5. The product feels professional and trustworthy (see `design.md`).
6. Everything the system does on the user's behalf is visible to the user, and nothing is sent without their approval.

### Non-goals (V1)
- Guaranteeing interviews or offers. Doorstep must never promise outcomes.
- Auto-submitting applications on employer sites, or storing job-portal passwords.
- Human operators, human review, or any manual back-office work.
- Adding jobs from outside the platform (no "paste a job URL" feature). All jobs come from Doorstep's own search.
- Reading the user's inbox, detecting replies, email delivery status tracking, recruiter reply handling, and proof of application. These come later (see tiers).
- Mobile apps, browser extension, WhatsApp/iMessage agent, employer features, community, referrals.

## 5. Product principles

1. **The user stays in control.** In V1 no email leaves the user's Gmail without the user's explicit approval of that exact email, and no application is submitted by Doorstep.
2. **Quality over volume.** Fewer, better, personalized messages and applications. Daily send caps are a feature.
3. **Automation does the searching; the user does the deciding.** Jobs, contacts, tailored documents and drafts are prepared automatically. The user reviews and acts.
4. **Honest AI.** AI writes from the user's real resume and LinkedIn data. It must never invent experience, employers, dates, or skills.
5. **Respect for recipients.** Every outreach email carries a simple opt-out, and opt-outs are honoured permanently.
6. **Minimal data.** Collect only what each feature needs. Sensitive fields (such as work authorization) are optional.
7. **Boring, reliable engineering.** Prefer simple, well-known patterns so a solo builder can maintain it.

## 6. Full feature catalog (end-state vision)

Tiers:
- **V1** = core, built first (detailed in Section 7).
- **V1.1** = next release, small follow-ups after V1 launches.
- **V2** = significant additions once V1 proves demand.
- **V3** = long-term vision.

### 6.1 Accounts and platform (AUTH, SET, PLAT)
| ID | Feature | Tier |
|---|---|---|
| AUTH-01 | Email + password sign-up, login, logout, password reset | V1 |
| AUTH-02 | Google sign-in | V1 |
| AUTH-03 | Route protection (single role: user) | V1 |
| AUTH-04 | Email verification before using outreach | V1 |
| SET-01 | Profile settings, theme (light, dark, system) | V1 |
| SET-02 | Connect and disconnect Gmail | V1 |
| SET-03 | Export my data and delete my account | V1 |
| SET-04 | Notification preferences | V1.1 |
| PLAT-01 | In-app notifications | V1 |
| PLAT-02 | Transactional email notifications (provider TBD) | V1.1 |
| PLAT-03 | Feature flags | V2 |
| PLAT-04 | Localization beyond English (for example Hindi) | V3 |
| PLAT-05 | Progressive web app, then native mobile apps | V2 |
| PLAT-06 | Public API and webhooks for power users | V3 |

### 6.2 Profile, LinkedIn and resume (PROF, LIN, RES, ATS)
| ID | Feature | Tier |
|---|---|---|
| PROF-01 | Profile and preferences: target roles, locations, work mode, job types, experience level | V1 |
| PROF-02 | Optional work authorization field (for example F-1/OPT, citizen, needs sponsorship) | V1 |
| LIN-01 | LinkedIn import: the user enters their LinkedIn profile URL and Doorstep fetches the available profile data through a gated LinkedIn provider. Fallbacks: upload the LinkedIn profile PDF or data export, or paste profile text | V1 (URL fetch is gated) |
| LIN-02 | Optional "Sign in with LinkedIn" for name, email and photo only (LinkedIn's open API gives no full profile) | V1.1 |
| LIN-03 | Merged candidate profile built from preferences + resume + LinkedIn | V1 |
| RES-01 | Resume upload (PDF, DOCX) and text parsing | V1 |
| RES-02 | AI-structured resume (editable by the user) | V1 |
| RES-03 | Multiple resume versions | V1.1 |
| RES-04 | Tailored resume per job, generated automatically | V1 |
| RES-05 | PDF export of tailored resume and cover letter | V1 |
| RES-06 | Cover letter generated automatically per job | V1 |
| RES-07 | DOCX export and templates | V1.1 |
| RES-08 | Resume builder from scratch | V2 |
| ATS-01 | ATS resume check with score and suggestions (logged-in) | V1 |
| ATS-02 | Public ATS checker page as a lead magnet (rate limited) | V1.1 |
| ATS-03 | Job-specific ATS match (resume vs a job description) | V1 |

### 6.3 Job discovery (JOB, CAT)
| ID | Feature | Tier |
|---|---|---|
| JOB-01 | Automatic job ingestion from public APIs and public ATS job-board endpoints | V1 |
| JOB-02 | Per-user job search derived from the merged candidate profile (queries built automatically) | V1 |
| JOB-03 | De-duplication and normalization of postings | V1 |
| JOB-04 | Relevance scoring and personalized feed | V1 |
| JOB-05 | Feed filters (see 7.4) and keyword search | V1 |
| JOB-06 | Save and hide jobs | V1 |
| JOB-07 | Scraping of public job sites (including LinkedIn jobs) through isolated, gated adapters in a separate worker | V1, gated (see 12) |
| JOB-08 | Saved searches and alerts (email, later WhatsApp) | V1.1 |
| JOB-09 | Visa sponsorship / OPT-friendly filter and company signals | V2 |
| JOB-10 | Startup signal discovery (recent funding, launches, hiring news) for unposted roles | V2 |
| JOB-11 | Ghost-job and stale-posting detection | V2 |
| JOB-12 | Embedding-based semantic matching | V2 |
| JOB-13 | Salary ranges and company insights | V3 |
| CAT-01 | Automatic categorization of each job: Outreach (valid contact found) or Apply directly (no contact) | V1 |
| CAT-02 | Offer both options on every job (outreach and apply) | V1.1, to confirm |

### 6.4 Outreach (OUT)
| ID | Feature | Tier |
|---|---|---|
| OUT-01 | Find a hiring contact and email for a job's company through an email-finder provider (placeholder, behind an interface) | V1 |
| OUT-02 | Email verification status; only verified addresses are sendable | V1 |
| OUT-03 | AI-drafted personalized email from resume + LinkedIn + job + contact | V1 |
| OUT-04 | Draft editor with approve, edit, skip | V1 |
| OUT-05 | Send through the user's Gmail (send-only permission) with daily caps and spacing | V1 |
| OUT-06 | Global and per-user suppression list, opt-out page, opt-out line in every email | V1 |
| OUT-07 | Outreach list and per-message detail with status (draft, approved, sent, failed) | V1 |
| OUT-08 | Manual "mark as replied" and "do not contact" | V1.1 |
| OUT-09 | One automatic follow-up if not marked as replied (user can disable) | V1.1 |
| OUT-10 | Optional "auto-send approved drafts" mode with guardrails | V1.1 |
| OUT-11 | Recruiter reply handling: automatic reply and bounce detection, email delivery status (needs Gmail read scope and a security assessment) | V2 |
| OUT-12 | Multi-step sequences and A/B variants | V2 |
| OUT-13 | Fallback contact search when an email bounces | V2 |
| OUT-14 | LinkedIn message drafts (user sends manually) | V2 |
| OUT-15 | Warm intro and referral finder | V3 |
| OUT-16 | Send-time optimization and outreach analytics | V2 |
| OUT-17 | Chat agent on WhatsApp / iMessage for daily matches and approvals | V3 |

Why follow-ups and "mark as replied" are V1.1: without reply tracking, an automatic follow-up could be sent to someone who already answered. Manual marking must exist before follow-ups.

### 6.5 Apply directly (APP)
| ID | Feature | Tier |
|---|---|---|
| APP-01 | "Prepare application" on an Apply directly job | V1 |
| APP-02 | AI-tailored resume and cover letter generated automatically | V1 |
| APP-03 | Single review screen: edit, approve, download PDF | V1 |
| APP-04 | "Open job site" handoff and "Mark as applied" (user-reported) | V1 |
| APP-05 | Application status: preparing, ready for review, approved, applied | V1 |
| APP-06 | Reusable answers to common application questions ("answer memory") | V1.1 |
| APP-07 | Proof of application (for example user-uploaded screenshot or email confirmation capture) | V2 |
| APP-08 | Application status sync from employer portals where possible | V3 |
| APP-09 | Interview preparation notes for applied jobs | V2 |
| APP-10 | Browser extension that autofills application forms | V2 |

### 6.6 Dashboard (DASH)
| ID | Feature | Tier |
|---|---|---|
| DASH-01 | One dashboard with two sections: Outreach and Applied directly, each with counts by status and a list | V1 |
| DASH-02 | Recent activity feed | V1 |
| DASH-03 | Weekly summary and goals | V2 |
| DASH-04 | Funnel analytics (sent, replied, interviews) | V2 |

### 6.7 Billing and plans (BILL)
| ID | Feature | Tier |
|---|---|---|
| BILL-01 | Stripe Checkout for subscriptions (USD) | V1 |
| BILL-02 | Stripe Customer Portal (change plan, cancel, invoices) | V1 |
| BILL-03 | Webhook-driven subscription sync | V1 |
| BILL-04 | Plan limits enforced on the server (usage counters) | V1 |
| BILL-05 | One-time packs | V1.1 |
| BILL-06 | Razorpay and UPI for India, local currency pricing | V2 |
| BILL-07 | Referral and affiliate program | V2 |
| BILL-08 | Employer-side payments (placements, talent pool) | V3 |

### 6.8 Marketing, legal, trust (MKT, LEG)
| ID | Feature | Tier |
|---|---|---|
| MKT-01 | Landing page, pricing page, how it works, FAQ | V1 |
| MKT-02 | SEO comparison and guide pages | V2 |
| MKT-03 | Community (paid or free) | V3 |
| LEG-01 | Terms of Service and Privacy Policy pages (templates, lawyer review before launch) | V1 |
| LEG-02 | Public opt-out page for email recipients | V1 |
| LEG-03 | Consent and audit records for key actions | V1 |
| LEG-04 | Data retention rules and automated deletion | V1.1 |
| LEG-05 | Region-specific compliance tooling (GDPR, India DPDP, CASL) | V2 |

### 6.9 Employer side (EMP), long term
| ID | Feature | Tier |
|---|---|---|
| EMP-01 | Startups browse a consented talent pool | V3 |
| EMP-02 | Warm introductions between candidates and startups | V3 |
| EMP-03 | Paid placement and hiring tools | V3 |

## 7. V1 core features in detail

### 7.1 Authentication and profile (AUTH-01..04, PROF-01..02, SET-01)
- User story: As a new user I sign up with email or Google, verify my email, and tell Doorstep what I am looking for.
- Acceptance criteria:
  - Sign-up, login, logout and password reset work; unauthenticated users cannot reach app pages.
  - A `profiles` row is created automatically for every new auth user.
  - The profile step captures: target roles (multi-value), target locations (multi-value, including "Remote"), work mode (remote, hybrid, onsite), job types (full-time, part-time, internship, contract), experience level, and optional work authorization.
  - All profile steps can be saved and resumed later. The app shows what is still missing.

### 7.2 LinkedIn import and resume (LIN-01, LIN-03, RES-01, RES-02, ATS-01, ATS-03)
- User story: As a user I give Doorstep my resume and my LinkedIn information once, check what it understood, and see how ATS-friendly my resume is.
- LinkedIn import (V1): the user enters their LinkedIn profile URL and Doorstep fetches the available profile data from it. Fetching goes through a **gated LinkedIn provider** (see Section 12), because LinkedIn's open API returns only basic identity data (name, email, photo), not experience or skills, and LinkedIn restricts automated access. The provider is disabled by default and may be implemented with a licensed data provider, an approved scraper, or both. Public profile pages show limited data, so the fallbacks are required and always available: upload the LinkedIn profile PDF, upload the LinkedIn data export, or paste profile text. Whatever the source, the user reviews and edits the result.
- Acceptance criteria:
  - PDF and DOCX resumes up to 5 MB are accepted; the LinkedIn PDF, export and pasted text are accepted; other file types are rejected with a clear message.
  - Text is extracted and converted to a structured profile (contact, summary, experience, education, skills, projects, certifications) for the resume and, separately, for LinkedIn. The user can edit both.
  - Doorstep builds a **merged candidate profile** and a **search profile** (titles, skills, locations, seniority, keywords) from preferences + resume + LinkedIn. Conflicts are shown to the user to resolve (for example different job titles).
  - The ATS report shows a 0 to 100 score with checks for sections present, formatting risks, keyword coverage (optionally against a chosen job), and length. Each failed check includes a plain-language fix.
  - The AI never adds experience that is not in the user's data.
  - Job search does not start until a resume (or LinkedIn data) exists.

### 7.3 Job discovery and categorization (JOB-01..06, CAT-01)
- User story: As a user I see fresh, relevant jobs without searching manually, and each job tells me how to go after it.
- Acceptance criteria:
  - After onboarding, Doorstep automatically runs a job search for the user using the search profile, and shows progress ("Finding jobs for you").
  - Sources are public APIs and public ATS job-board endpoints. Scraping adapters (JOB-07) exist only behind the gate described in Section 12.
  - Postings from all sources are normalized and de-duplicated by a deterministic hash.
  - Each job is scored for relevance to the user and appears in the user's feed only if it passes a minimum score.
  - Each job is placed in a category: **Outreach** if a valid contact email is found for its company, **Apply directly** otherwise. While the contact lookup is pending the job shows as "Checking for a contact".
  - Searches refresh automatically (scheduled) and on demand with a refresh limit per plan.
  - Users can save or hide a job; hidden jobs never reappear.
  - There is no way to add a job manually or by URL.

### 7.4 Search and filters (JOB-05)
Filters available in the jobs feed (V1):
| Filter | Notes |
|---|---|
| Keyword search | Title, company, description text |
| Category | All, Outreach, Apply directly |
| Location | City or country; multi-select |
| Work mode | Remote, hybrid, onsite |
| Job type | Full-time, part-time, internship, contract |
| Experience level | Student, entry, mid, senior (best-effort from the posting) |
| Posted | Last 24 hours, 3 days, 7 days, 30 days |
| Company | Text search |
| Status | New, saved, hidden, acted on |
| Sort | Relevance (default), newest |

Later filters: salary range, visa sponsorship, company size, funding stage.

### 7.5 Apply directly (APP-01..05, RES-04..06)
- User story: As a user I open an Apply directly job, get a tailored resume and cover letter automatically, review them once, and apply on the employer's site.
- Flow: Prepare application, automatic tailoring, review and approve, download PDF, open job site, mark as applied.
- Acceptance criteria:
  - "Prepare application" creates the application and starts tailoring in the background; the user sees "Preparing" and is notified when it is ready.
  - The review screen shows the tailored resume and the cover letter side by side with the job description. The user can edit text, and a clear indicator marks anything the AI changed.
  - The AI uses only facts from the user's data. A validation step flags employers, titles or dates that are not in the source.
  - The user approves the documents, downloads them as PDF, and opens the employer's site from the same screen.
  - After applying, the user presses "Mark as applied". The job then appears under "Applied directly" on the dashboard.
  - Doorstep does not submit applications and does not store job-portal passwords.

### 7.6 Outreach (OUT-01..07)
- User story: As a user I open an Outreach job and get a ready-to-review email to the right person at that company.
- Flow: contact found and verified, AI draft, review, approve, scheduled, sent.
- Acceptance criteria:
  - Contacts and email-finder results are cached per company; the provider is swappable and defaults to a mock in development.
  - Only addresses with status `valid` can be queued. Others are never shown as sendable.
  - Drafts are editable. The user must press an explicit approve action per email. Nothing is sent otherwise.
  - Sending uses the Gmail API with the send-only permission, honours the user's daily cap and a minimum spacing between emails, and is idempotent (a retry never sends the same message twice).
  - Every email includes a plain opt-out line with a link to the Doorstep opt-out page. A recipient who opts out is added to a global suppression list and is never emailed again by any user.
  - V1 shows status up to `sent` (or `failed` with a reason). Reply and delivery tracking are not in V1.
  - Failures show a clear reason and a safe retry action.

### 7.7 Dashboard (DASH-01, DASH-02)
- One dashboard, two sections:
  - **Outreach:** counts and list by status (Draft, Approved, Sent, Failed).
  - **Applied directly:** counts and list by status (Preparing, Ready for review, Approved, Applied).
- Every count links to the relevant filtered list. Empty states tell the user what to do next. A recent-activity feed shows the last actions.
- Replies, email status beyond "sent", and proof are not shown in V1.

### 7.8 Billing (BILL-01..04)
- User story: As a user I pick a plan, pay with Stripe, and my limits change immediately.
- Acceptance criteria:
  - Plans and limits are defined in one config file with placeholder prices and limits (Section 9).
  - Checkout, customer portal and webhooks work; the webhook handler is idempotent and verifies the signature.
  - Limits are enforced on the server for job searches and refreshes, tailored applications, drafts, and sends.
  - A failed payment moves the user to a restricted state without deleting data.

### 7.9 Legal and trust (LEG-01..03)
- Terms, Privacy Policy and opt-out pages exist and are linked in the footer and sign-up flow. Text is a template flagged "pending legal review".
- Key actions (Gmail connected, email approved, application prepared, account deleted) are written to an audit log.

## 8. Roles and permissions

There is one role: **user**. A user can only read and write their own data. Shared reference data (jobs, companies) is read-only for users. Service code (Edge Functions and the scraper worker) uses the service role. No person has an admin role in the app.

| Capability | User |
|---|---|
| Manage own profile, LinkedIn data, resumes | Yes |
| See jobs and own matches | Yes |
| Create outreach drafts, approve, send | Yes (own only) |
| Prepare and track own applications | Yes (own only) |
| See other users' data | Never |
| Read raw Gmail tokens | Never |

## 9. Plans and pricing

Decided on 2026-12-16 (D-062). The app reads prices and limits from `src/config/plans.ts`; Stripe holds the Price objects. Visitors in India see rupees (GST included); everyone else sees US dollars. Each paid plan is billed monthly or as a 3-month pack.

| Plan | India | International | Job refreshes | Tailored applications | Outreach drafts | Emails sent (daily cap) | Startup leads | ATS checks |
|---|---|---|---|---|---|---|---|---|
| Free | ₹0 | $0 | 12 | 6 | 8 | 10 (2) | 8 | 3 |
| Pro | ₹399/month, ₹999 for 3 months | $9/month, $24 for 3 months | 60 | 40 | 60 | 150 (10) | 30 | 40 |
| Max | ₹799/month, ₹1,999 for 3 months | $24/month, $59 for 3 months | 200 | 150 | 300 | 600 (25) | 150 | 150 |

Limits are per calendar month (UTC). Free lets a user try every feature, including a few real emails from their own Gmail, so they can see a founder reply before paying. Cost per user at these limits is recorded in `Memory.md` (D-062).

## 10. Success metrics

- Activation: percent of new users who complete the profile, upload a resume, and see matched jobs within 24 hours.
- Engagement: applications prepared and emails approved per active user per week.
- Quality: user rating (thumbs up or down) on drafts and tailored documents; share of drafts sent without edits.
- Recipient health: opt-out and complaint rate (must stay very low).
- Revenue: free to paid conversion; monthly churn.
- Data quality: share of jobs where a valid contact was found; duplicate rate; stale-job rate.

## 11. Constraints and assumptions

- Solo founder. Everything must run without human operations.
- Tech stack is fixed for V1: Next.js and Supabase (see `Architecture.md`).
- AI provider for now: Groq API, behind a swappable wrapper.
- Hosting (Cloudflare or Vercel with Supabase) is undecided. Code must stay portable.
- Scraping needs a separate long-running worker (headless browsers do not run in Supabase Edge Functions); where it runs is undecided.
- Email-finder provider is a placeholder; quality and cost are unknown.
- LinkedIn profile data comes from the user-entered profile URL through the gated provider, with upload and paste as fallbacks (Section 7.2).
- English only in V1.

## 12. Risks and compliance (to be reviewed with a lawyer before launch)

This section lists requirements the product must respect. It is not legal advice.

- **Job sources and scraping (highest uncertainty).** Public APIs and public ATS endpoints are the safe base. Scraping public job sites can breach a site's terms of use, and LinkedIn's terms prohibit automated scraping and LinkedIn actively blocks it. Because the founder wants scraping, it is built as a **gated, isolated feature**: each scraper adapter is off by default, enabled per source only after the founder records a decision in `Memory.md`, runs in a separate worker, uses public pages only, never logs in or uses fake accounts, respects rate limits, stops when blocked instead of evading, and is replaceable by a licensed data provider. Get legal advice before enabling any scraper, LinkedIn first of all.
- **LinkedIn profile fetching by URL.** The founder wants the profile fetched from the URL the user enters. This is treated like scraping: it sits behind the `LinkedInProfileProvider` interface, is disabled by default (`LINKEDIN_PROFILE_FETCH=disabled`), and is enabled only after the founder records an approval and legal advice in `Memory.md`. Fetch only data that is publicly available, only for the URL the user entered for their own profile, never log in or use fake accounts, and always keep the upload and paste fallbacks. Tell the user plainly what was fetched and let them edit it. Store only the fields in the structured profile schema.
- **Gmail API.** The send-only scope is a sensitive scope that needs Google verification; reading mail is a restricted scope that needs an annual third-party security assessment. V1 uses send-only. Start verification early.
- **Cold email rules.** CAN-SPAM (US), GDPR and ePrivacy (EU/UK), CASL (Canada) and India's data protection law apply in different ways. V1 requirements: honest sender identity (the user's own Gmail), a visible opt-out in every email, fast and permanent honouring of opt-outs, no deceptive subject lines, daily caps.
- **Contact data sourcing.** Work emails of named people are personal data. Use providers that document lawful collection, store only name, title, company, email and verification status, and support deletion.
- **Work authorization data.** Optional, minimal, never used to exclude jobs unless the user sets a filter, and deletable.
- **Credentials.** Not stored in V1.
- **Claims.** No guarantees of interviews or offers. Marketing copy must not overstate results or invent statistics.
- **AI output.** Drafts and tailored documents are suggestions; the user reviews and is the sender or applicant. The AI must not fabricate content.
- **Reputation.** Poor outreach can hurt the user's Gmail reputation. Caps, spacing and quality drafts are part of the product.
- **Cost control.** Email-finder lookups and LLM calls cost money. Cache per company, cap lookups per day, and enforce plan limits.

## 13. Reference competitors (for context only, do not copy)

Backdoor (founder outreach), NextGenApply and Scale.jobs (human-assisted applications), Simplify and Jobright (autofill and matching), LazyApply, Sonara, JobCopilot and AIApply (auto-apply bots), JobFinder AI and Sendout (outreach plus apply). Doorstep's own differentiators (USP) will be defined after the core is built.

## 14. Open questions

1. Final name check: domain, trademark, app stores for "Doorstep".
2. Which public job APIs and ATS endpoints to use first, and their terms.
3. Which email-finder provider to use and its cost per lookup.
4. Pricing, limits, and subscription versus packs. Decided 2026-12-16 (D-062): Free, Pro and Max, monthly or 3-month packs, rupees in India and dollars elsewhere; see section 9.
5. Hosting choice for the Next.js app and where the scraper worker runs.
6. Transactional email provider for notifications.
7. Scraping decisions per source (record in `Memory.md`), and whether to use a licensed data provider instead.
8. Should every job offer both options (outreach and apply directly)? V1 default: no, strict split by category.
9. Whether the public ATS checker is in V1 or V1.1.
10. How the LinkedIn profile provider is implemented (licensed data provider, approved scraper, or both) and when it is enabled.

## 15. Glossary

- **ATS**: applicant tracking system, the software employers use to receive and filter applications.
- **Outreach**: direct email to a hiring contact about a job.
- **Apply directly**: the user applies on the employer's own site using documents Doorstep prepared.
- **Search profile**: queries and keywords generated from the user's merged profile.
- **Category (route)**: whether a job is Outreach or Apply directly.
- **Suppression list**: email addresses that must never be contacted.
- **RLS**: Row Level Security, the database rule system that restricts which rows each user can read or write.
