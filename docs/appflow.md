# Doorstep: App Flow

- Status: Draft v0.2 (2026-11-28)
- Purpose: one place that shows how a user moves through the whole application, screen by screen and state by state, so humans and AI agents build the same thing.
- Diagrams use Mermaid (renders in GitHub, VS Code with a Mermaid extension, and most Markdown viewers) plus plain-text wireframes.
- Scope: V1 only unless a section says "later". For tiers see `PRD.md`. For data see `DATABASE.md`.
- Reminder: there is **one role (user)**. No admin, no operator, no human review. Jobs are never added manually or by URL.

---

## 1. Product in one picture

```mermaid
flowchart LR
    A["Sign up / log in"] --> B["Profile and preferences"]
    B --> C["Upload resume + import LinkedIn data"]
    C --> D["Merged profile and search profile"]
    D --> E["Doorstep searches jobs automatically"]
    E --> F["Personalized job feed"]
    F --> G{"Contact email found for the company?"}
    G -- "Yes" --> H["Category: Outreach"]
    G -- "No" --> I["Category: Apply directly"]
    H --> J["AI drafts email -> user approves -> sent from user's Gmail"]
    I --> K["AI tailors resume + cover letter -> user reviews once -> user applies on employer site"]
    J --> L["Dashboard: Outreach"]
    K --> M["Dashboard: Applied directly"]
```

## 2. Screen map (navigation)

```mermaid
flowchart TD
    Landing["Landing / Pricing / How it works"] --> Signup["Sign up"]
    Landing --> Login["Log in"]
    Signup --> Onboarding
    Login --> Dashboard
    subgraph Onboarding["Onboarding (first time)"]
        O1["1. Preferences"] --> O2["2. Resume upload"] --> O3["3. LinkedIn import"] --> O4["4. Review merged profile"] --> O5["5. Finding jobs for you"]
    end
    O5 --> Jobs
    subgraph App["Signed-in app (sidebar)"]
        Dashboard["Dashboard"]
        Jobs["Jobs (feed + filters)"] --> JobDetail["Job detail"]
        JobDetail --> Review["Application review (Apply directly)"]
        JobDetail --> Draft["Email draft editor (Outreach)"]
        Applications["Applications list"] --> Review
        Outreach["Outreach list"] --> Draft
        Profile["Profile (preferences, resume, LinkedIn, ATS)"]
        Billing["Billing"]
        Settings["Settings (account, Gmail, theme, data)"]
    end
    Footer["Public: Terms, Privacy, Opt-out page"]
```

Sidebar order: Dashboard, Jobs, Applications, Outreach, Profile, Billing, Settings.

## 3. First-time user journey

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web app
    participant DB as Supabase
    participant F as Edge Functions
    participant AI as Groq LLM
    U->>W: Sign up (email or Google), verify email
    W->>DB: Auth user + profiles + candidate_profiles (trigger)
    U->>W: Step 1 preferences (roles, locations, work mode, job types, experience, optional work authorization)
    W->>DB: Save candidate_profiles
    U->>W: Step 2 upload resume (PDF or DOCX)
    W->>DB: Store file, extract text
    W->>AI: Structure resume (JSON, Zod validated)
    AI-->>W: Structured resume
    U->>W: Edit and confirm resume data
    U->>W: Step 3 LinkedIn profile URL (or profile PDF, export, or pasted text as fallback)
    W->>AI: Structure LinkedIn data
    U->>W: Step 4 review merged profile, resolve conflicts
    W->>DB: Save search_profile, queue job_search_runs
    W-->>U: Step 5 "Finding jobs for you" (progress)
    F->>DB: run-job-search: query sources, score, create job_matches
    F->>DB: lookup-contacts: set job routes
    F->>DB: notification "Your jobs are ready"
    U->>W: Opens Jobs feed
```

Onboarding rules:
- Steps 1 and 2 are required before job search can start; step 3 is strongly recommended (skippable). Each step saves immediately and can be resumed later.
- If the user leaves, the dashboard shows a checklist of what is missing.
- The user cannot skip to jobs without at least a resume or LinkedIn data.

## 4. Onboarding screens

| Step | Screen | Inputs | Result |
|---|---|---|---|
| 1 | Preferences | Target roles (tags), locations (tags, includes Remote), work mode, job types, experience level, work authorization (optional, clearly marked optional) | `candidate_profiles` saved |
| 2 | Resume | File drop (PDF, DOCX, 5 MB max). After upload: extracted sections in editable form | `resumes` row, `structured` saved, marked primary |
| 3 | LinkedIn | Primary: enter the LinkedIn profile URL; Doorstep fetches the available profile data through the gated provider. If the provider is disabled, blocked or returns little: upload the profile PDF or data export, or paste profile text. Help text explains how to download the PDF | `linkedin_imports` row (`source` = url, pdf, export or paste) |
| 4 | Merged profile | Side-by-side summary (resume, LinkedIn, preferences). Conflicts flagged (for example two current titles); the user picks | `search_profile` generated and saved |
| 5 | Finding jobs | Progress state (queued, searching, matching, checking contacts). User may leave; a notification arrives when ready | First `job_search_runs` completed |

Error states: unreadable file (explain and offer paste), unsupported type, file over 5 MB, AI structuring failed (offer retry or manual edit), no jobs found (suggest broadening roles or locations).

## 5. Job discovery pipeline

```mermaid
flowchart TD
    subgraph Trigger["Triggers"]
        T1["Onboarding finished"]
        T2["User presses Refresh"]
        T3["Scheduled refresh"]
    end
    Trigger --> Q["request_job_search: plan limit check, queued job_search_runs row"]
    Q --> R["Edge Function run-job-search"]
    R --> B["Build queries from search_profile"]
    B --> S1["Public APIs"]
    B --> S2["Public ATS endpoints"]
    B --> S3["Scraper worker (gated, off by default)"]
    S1 --> N["Normalize + dedupe_hash"]
    S2 --> N
    S3 --> N
    N --> J[("jobs table")]
    J --> SC["Score each job for this user"]
    SC --> M{"Score at least minimum?"}
    M -- "No" --> X["Discard for this user"]
    M -- "Yes" --> JM[("job_matches")]
    JM --> LC["lookup-contacts for companies not yet looked up"]
    LC --> RT["Set jobs.route: outreach or direct_apply"]
    RT --> NT["Notification: your jobs are ready"]
    G["Global sync-jobs (scheduled)"] --> N
```

## 6. Categorization (the two categories)

```mermaid
flowchart TD
    A["Job in the user's feed, route = pending"] --> B["Company already looked up and cache fresh?"]
    B -- "No" --> C["lookup-contacts: EmailFinder"]
    B -- "Yes" --> D["Use cached result"]
    C --> D
    D --> E{"At least one contact with email_status = valid?"}
    E -- "Yes" --> F["route = outreach"]
    E -- "No / not found" --> G["route = direct_apply"]
    A --> H{"Pending longer than ROUTE_PENDING_MAX_HOURS?"}
    H -- "Yes" --> G
```

Rules:
- Category belongs to the job, not the user. All users see the same category for the same job.
- A job shows "Checking for a contact" while pending.
- A job has exactly one category in V1. Offering both options is tier V1.1 and still to be confirmed.

## 7. Jobs feed screen

```
+--------------------------------------------------------------------------+
| Jobs                                                    [Refresh jobs]   |
| Search: [ keywords .......................... ]                          |
| Tabs:  All (128)   Outreach (41)   Apply directly (79)   Checking (8)    |
+--------------------+-----------------------------------------------------+
| Filters            |  Product Analyst                          2 days ago |
|  Location          |  Acme Labs, Bengaluru, Hybrid                       |
|  Work mode         |  [Outreach]   Match 86          [Save] [Hide]       |
|  Job type          |  ---------------------------------------------------|
|  Experience level  |  Data Engineer                             5 hrs ago |
|  Posted            |  Northwind, Remote                                  |
|  Company           |  [Apply directly]  Match 81     [Save] [Hide]       |
|  Status            |  ---------------------------------------------------|
|  Sort: Relevance   |  ... keyset pagination ("Show more")                |
+--------------------+-----------------------------------------------------+
```

Behaviour:
- Default tab is All, sorted by relevance. Filters are described in `PRD.md` Section 7.4 and stored in the URL query string so views are shareable and restorable.
- Rows show title, company, location, work mode, posted time, category badge, match score, and actions.
- Hidden jobs disappear and never return. Saved jobs are found with the Status filter.
- Empty states: "No jobs match these filters" (clear filters), "No jobs yet" (broaden your preferences).

## 8. Job detail screen

```
+--------------------------------------------------------------------------+
| < Jobs                                                                   |
| Product Analyst                                                          |
| Acme Labs, Bengaluru, Hybrid, Full-time, posted 2 days ago               |
| [Category badge]                                                         |
|                                                                          |
| Outreach job:         [Write email]            "Contact: Priya N., Head  |
|                                                 of Product (valid)"      |
| Apply-directly job:   [Prepare application]    "No contact found."       |
|                                                                          |
| Match: why this job fits (skills and titles matched)                     |
| Job description (reading column, plain text)                             |
+--------------------------------------------------------------------------+
```

- Outreach jobs show the contact (name, title, verified badge) and "Write email".
- Apply directly jobs show "Prepare application".
- If a plan limit is reached, the button explains what limit and links to Billing.
- If the user already acted on the job, the button becomes "View draft" or "View application".

## 9. Apply directly flow

### 9.1 States

```mermaid
stateDiagram-v2
    [*] --> preparing: Prepare application
    preparing --> ready_for_review: AI tailoring finished and validated
    preparing --> failed: AI failed or timed out
    failed --> preparing: User retries
    ready_for_review --> approved: User approves documents
    approved --> applied: User presses Mark as applied
    preparing --> cancelled: User cancels
    ready_for_review --> cancelled: User cancels
    approved --> cancelled: User cancels
    applied --> [*]
    cancelled --> [*]
```

### 9.2 Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web app
    participant DB as Supabase
    participant F as prepare-application
    participant AI as Groq LLM
    U->>W: Prepare application (job, resume)
    W->>DB: create_direct_application (limit check) status preparing
    W-->>U: "Preparing" state
    F->>DB: claim preparing rows
    F->>AI: Tailor resume and write cover letter (user data only)
    AI-->>F: Structured resume + cover letter
    F->>F: Validate facts against source data, store ai_flags
    F->>DB: status ready_for_review + notification
    U->>W: Open review screen
    U->>W: Edit text, approve
    W->>DB: approve_direct_application -> approved
    W->>W: Generate PDFs, store in documents
    U->>W: Download PDF, press Open job site
    U->>U: Applies on the employer site
    U->>W: Mark as applied
    W->>DB: mark_applied -> applied, applied_at
```

### 9.3 Review screen

```
+--------------------------------------------------------------------------+
| Review application: Product Analyst, Acme Labs         Status: Ready     |
+--------------------------+----------------------------+------------------+
| Tailored resume          | Cover letter               | Job description  |
| (editable sections,      | (editable text)            | (read only)      |
| changes from the         |                            |                  |
| original highlighted)    |                            |                  |
+--------------------------+----------------------------+------------------+
| Checks: 2 items need your attention (a date not in your resume)          |
|                                                                          |
| [Approve documents]  [Download PDFs]  [Open job site]  [Mark as applied] |
+--------------------------------------------------------------------------+
```

Rules:
- "Download PDFs" and "Open job site" become active after approval. "Mark as applied" is active after the user has opened the job site or approved the documents (do not block the user; this is self-reported).
- AI flags are shown in plain language and must be resolved or dismissed before approval.
- The user can regenerate a section (counts toward limits) or edit by hand.

## 10. Outreach flow

### 10.1 States

```mermaid
stateDiagram-v2
    [*] --> draft: Write email (AI draft created)
    draft --> approved: User approves and schedules
    draft --> cancelled: User skips or deletes
    approved --> draft: User edits before sending
    approved --> cancelled: User cancels
    approved --> sending: send-outreach picks it up
    sending --> sent: Gmail send succeeded
    sending --> failed: Send error
    failed --> draft: User chooses to retry
    sent --> [*]
    cancelled --> [*]
```

### 10.2 Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web app
    participant DB as Supabase
    participant AI as Groq LLM
    participant F as send-outreach
    participant G as Gmail API
    U->>W: Write email (Outreach job)
    W->>DB: Pick best valid contact, check plan limit
    W->>AI: Draft subject and body (resume, LinkedIn, job, contact)
    AI-->>W: Draft
    W->>DB: outreach_messages status draft
    U->>W: Edit and press Approve and schedule
    W->>DB: approve_outreach (checks) -> approved, scheduled_for
    F->>DB: claim due approved messages
    F->>F: Re-check suppression, caps, Gmail connection, contact status
    F->>DB: approved -> sending (compare and set)
    F->>G: Send (opt-out footer included)
    G-->>F: message id, thread id
    F->>DB: status sent, sent_at, ids
    F->>DB: notification "Email sent"
```

### 10.3 Draft editor

```
+--------------------------------------------------------------------------+
| Email to Priya N., Head of Product, Acme Labs     [Valid]                |
| From: your Gmail address (Connect Gmail if not connected)                |
| Subject: [ ................................................ ]           |
| Body:    [ editable text ...................................... ]       |
|          [ ...................................................... ]       |
| Footer (cannot be removed): opt-out line with link                       |
|                                                                          |
| Suggested draft. Review before sending.   Word count: 112                |
| [Approve and schedule]   [Save draft]   [Skip]                           |
+--------------------------------------------------------------------------+
```

Rules:
- If Gmail is not connected, "Approve and schedule" is replaced by "Connect Gmail".
- After approval the screen shows "Will send on [date, time]" and a "Cancel" action until sending starts.
- If the daily cap is full, the scheduled time moves to the next available slot, and the screen says so.
- Opt-out flow: recipient opens the link, confirms, and is added to the global suppression list. Any pending message to that address is cancelled.

## 11. Dashboard

```
+--------------------------------------------------------------------------+
| Dashboard                                                                |
|                                                                          |
| Outreach                                                  [View all]     |
|  Drafts to review | Approved | Sent | Failed                             |
|        6          |    3     |  14  |   1                               |
|  Recent: list of the latest outreach items with status badge             |
|                                                                          |
| Applied directly                                          [View all]     |
|  Preparing | Ready for review | Approved | Applied                      |
|      2     |        4         |     1    |   9                          |
|  Recent: list of the latest applications with status badge               |
|                                                                          |
| Recent activity: timeline of the latest actions                          |
| Checklist (only if onboarding incomplete)                                |
+--------------------------------------------------------------------------+
```

Rules:
- Two sections, separate categories, as required: **Outreach** and **Applied directly**.
- Each number links to the matching list with the status filter applied.
- Not in V1: replies, email delivery status beyond "sent", proof of application, funnel analytics.

## 12. Plans, limits and billing

```mermaid
flowchart TD
    A["User action: refresh jobs / prepare application / write email / send"] --> B{"Within plan limit?"}
    B -- "Yes" --> C["Proceed and increment usage_counters"]
    B -- "No" --> D["Show limit message with Upgrade action"]
    D --> E["Pricing / Billing page"]
    E --> F["Stripe Checkout"]
    F --> G["Stripe webhook: verify, record event, update subscriptions and profiles.plan"]
    G --> H["Limits update immediately"]
    I["Payment fails"] --> J["Restricted state: no new actions, data kept, banner to fix payment"]
```

Counted actions: job searches and refreshes, tailored applications, email drafts, emails sent, ATS checks. Limits are placeholders in `config/plans.ts`.

## 13. Settings and account

- Account: name, email, password, delete account (type to confirm), export my data.
- Gmail: connect and disconnect, connected address, daily send cap (within plan limit).
- Appearance: Light, Dark, System.
- Notifications (V1.1): email notification preferences.
- Delete account removes all rows and stored files, revokes the Gmail token, and keeps only a minimal audit record without personal data.

## 14. Notifications (in-app)

| Event | Message |
|---|---|
| First job search complete | "Your jobs are ready. Review your matches." |
| Application ready | "Your application for [job] is ready to review." |
| Application preparation failed | "We could not prepare your application for [job]. Try again." |
| Email sent | "Your email to [company] was sent." |
| Email failed | "Your email to [company] was not sent: [reason]." |
| Gmail connection expired | "Reconnect Gmail to send emails." |

## 15. Background work timeline

```mermaid
flowchart LR
    C1["Cron every minute"] --> F1["run-job-search"]
    C1 --> F2["lookup-contacts"]
    C1 --> F3["prepare-application"]
    C2["Cron every 5 minutes"] --> F4["send-outreach"]
    C3["Cron every few hours"] --> F5["sync-jobs"]
    C4["Cron hourly, V1.1"] --> F6["schedule-followups"]
    C5["Cron daily, V1.1"] --> F7["expire-data"]
    W["Scraper worker, gated"] --> F5
```

## 16. Global states every screen must handle

| State | Requirement |
|---|---|
| Loading | Skeleton blocks (no spinners that shift layout) |
| Empty | Say what is missing and offer the next action |
| Error | Plain explanation and a retry or alternative action |
| Limit reached | Say which limit, when it resets, and offer Upgrade |
| Offline or slow | Keep user input; show a retry |
| Signed out or expired session | Redirect to login and return to the same page after login |

## 17. Later (not in V1, do not build yet)

- Recruiter reply handling, automatic reply and bounce detection, email delivery status.
- Proof of application, application status sync.
- Manual "mark as replied", follow-up emails, auto-send mode (V1.1).
- Saved searches and alerts, multiple resume versions, answer memory.
- Both options on every job, visa sponsorship filter, salary filter.
- WhatsApp agent, browser extension, mobile apps, employer side, referrals.
