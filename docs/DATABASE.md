# Doorstep: Database and Security Rules

- Status: Draft v0.2 (2026-11-28). Replaces v0.1.
- Source of truth for the real schema is `supabase/migrations/`. This file is the design the migrations must follow. If a migration differs, update this file and log it in `Memory.md`.
- Database: Supabase Postgres, `public` schema unless noted. Primary keys are `uuid` (default `gen_random_uuid()`). All tables have `created_at timestamptz default now()`; mutable tables also have `updated_at` maintained by a trigger.
- There is ONE application role: the signed-in user. There is no admin role, no `is_admin()` function, and no operator tables. Background code uses the Supabase service role.

---

## 1. Conventions

- Table and column names: `snake_case`, plural table names.
- Every user-owned table has `user_id uuid not null references auth.users(id) on delete cascade`.
- Deleting a user cascades to all their data (supports account deletion). Storage objects are deleted by the delete-account service.
- Statuses use Postgres enums (listed below).
- Never store secrets in plain text. Gmail refresh tokens are encrypted before insert.
- Add indexes for every foreign key and for each filter listed under "Indexes".
- Asynchronous work uses the database as a queue: rows with status `queued` or `preparing` are picked up by Cron-triggered Edge Functions using `FOR UPDATE SKIP LOCKED`.

## 2. Enums

| Enum | Values |
|---|---|
| `plan_tier` | `free`, `pro`, `max` (renamed from `free`, `starter`, `pro` by migration 0026, D-062) |
| `subscription_status` | `active`, `trialing`, `past_due`, `canceled`, `incomplete` |
| `work_mode` | `remote`, `hybrid`, `onsite` |
| `job_type` | `full_time`, `part_time`, `internship`, `contract` |
| `experience_level` | `student`, `entry`, `mid`, `senior` |
| `job_route` | `pending`, `outreach`, `direct_apply` (the job category) |
| `match_state` | `new`, `saved`, `hidden` |
| `contact_lookup_status` | `pending`, `found`, `not_found`, `error` |
| `email_status` | `unknown`, `valid`, `risky`, `invalid` |
| `search_run_status` | `queued`, `running`, `completed`, `failed` |
| `outreach_status` | `draft`, `approved`, `sending`, `sent`, `failed`, `cancelled` |
| `outreach_type` | `initial`, `followup` (follow-up used from V1.1) |
| `direct_application_status` | `preparing`, `ready_for_review`, `approved`, `applied`, `failed`, `cancelled` |
| `source_kind` | `api`, `ats_public`, `scraper` |

## 3. Tables

### 3.1 Users and profile

**profiles** (one row per auth user, created by trigger)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | = `auth.users.id` |
| email | text | copy for convenience |
| full_name | text | |
| plan | plan_tier | default `free`; changed only by service role (synced from subscriptions) |
| onboarding_completed | boolean | default false |
| theme_preference | text | `light` / `dark` / `system` |
| created_at, updated_at | timestamptz | |

No `role` column. Everyone is a user.

**candidate_profiles** (preferences and the derived search profile, one per user)
| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK, FK | |
| target_roles | text[] | |
| target_locations | text[] | include "Remote" as a value |
| work_modes | work_mode[] | |
| job_types | job_type[] | |
| experience_level | experience_level null | |
| work_authorization | text null | optional and sensitive; nullable by design |
| linkedin_url | text null | reference only; never fetched |
| search_profile | jsonb | generated from preferences + resume + LinkedIn: `{titles[], keywords[], skills[], locations[], seniority, queries[]}` |
| search_profile_updated_at | timestamptz null | set when the user confirms onboarding step 4; regeneration runs only after that |
| profile_choices | jsonb | answers to resume-versus-LinkedIn conflicts: `{current_title, location, name}`, each `resume` or `linkedin`. Written only by service code; users have no update grant (migration 0012) |
| daily_send_cap | int | default from `config/constants.ts`, limited by plan |
| followups_enabled | boolean | V1.1, default true |
| attach_resume | boolean | default false; new first emails carry the resume as a PDF (migration 0032) |
| needs_sponsorship | text[] | optional; countries where the user needs a visa sponsor, `US` and `GB` only (migration 0034) |
| followup_after_days | int | V1.1, default 5 |
| updated_at | timestamptz | |

### 3.2 Resume, LinkedIn data and ATS

**resumes**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| file_path | text | path in private `documents` bucket: `{user_id}/resume/{resume_id}/{filename}` |
| original_filename | text | |
| mime_type | text | |
| parsed_text | text | extracted text |
| structured | jsonb | structured resume (shape below) |
| is_primary | boolean | at most one primary per user (partial unique index) |

**linkedin_imports** (data the user provided from LinkedIn)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| source | text | `url`, `pdf`, `export`, or `paste` |
| source_url | text null | the LinkedIn profile URL when `source = 'url'` |
| file_path | text null | in `documents` bucket: `{user_id}/linkedin/{import_id}/{filename}` |
| parsed_text | text | |
| structured | jsonb | same shape as resume `structured` |
| is_active | boolean | the latest import in use; at most one active per user |
| imported_at | timestamptz | |

Structured profile JSON shape (validated by Zod in `lib/ai/schemas/profile.ts`): `contact {name, email, phone, location, links[]}`, `headline`, `summary`, `experience[] {company, title, location, start, end, bullets[]}`, `education[]`, `skills[]`, `projects[]`, `certifications[]`.

**ats_checks**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| resume_id | uuid FK | |
| job_id | uuid FK null | present for job-specific checks |
| score | int | 0 to 100 |
| report | jsonb | `{version: 1, checks[] {id, category, label, status, points, maxPoints, severity, detail, fix}, keywords {source, found[], missing[]} or null, words, job {id, title, company} or null, suggestions[], suggestionsStatus}`. Written only by service code (T11); never holds resume text |

### 3.3 Companies, contacts and jobs (shared reference data, written only by service code)

**companies**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| name | text | |
| domain | text unique null | normalized, lowercase |
| contact_lookup_status | contact_lookup_status | default `pending` |
| contact_looked_up_at | timestamptz null | lookups are cached; refresh after the TTL in config |
| contact_lookup_claimed_at | timestamptz null | set while a worker is looking this company up (queue claim) |

**contacts** (email-finder results, per company)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK | |
| full_name | text null | |
| title | text null | |
| email | text | lowercase |
| email_status | email_status | |
| source | text | provider id (`mock`, `hunter`) |
| role_kind | text null | `founder`, `leader`, `hiring` or `generic` (T36, migration 0027) |
| verified_at | timestamptz null | when the provider last verified the address |
| found_from | text null | the http(s) page the address was seen on, or `hunter.io`; shown in the draft editor |
| found_at | timestamptz | |
| Unique | (company_id, email) | |

Contacts are personal data. Keep only these fields. Delete on request.

**jobs**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| source | text | adapter id |
| source_kind | source_kind | |
| source_job_id | text | |
| company_id | uuid FK null | |
| company_name | text | |
| title | text | |
| location | text null | |
| country | text null | |
| work_mode | work_mode null | |
| job_type | job_type null | |
| experience_level | experience_level null | best-effort from title and description |
| description | text | plain text |
| apply_url | text | the employer or source page where the user applies |
| posted_at | timestamptz null | |
| fetched_at | timestamptz | |
| dedupe_hash | text unique | sha-256 of normalized company + title + location |
| route | job_route | default `pending`; set to `outreach` when the company has a valid contact, else `direct_apply` |
| route_updated_at | timestamptz null | |
| raw | jsonb | original payload |
| is_active | boolean | default true; false when expired or gone |
| search_vector | tsvector | generated from title, company, description |

Unique: (`source`, `source_job_id`). All jobs come from ingestion. There is no table path or column for user-added jobs.

**job_matches** (the user's personalized feed; also stores save and hide)
| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK | |
| job_id | uuid FK | |
| score | numeric | 0 to 100 relevance score |
| state | match_state | default `new` |
| matched_at | timestamptz | |
| PK | (user_id, job_id) | |

**company_leads** (T37, migration 0029: a company with a dated, linked signal and no posted job; one per company, written by the service role through `upsert_company_lead`, which keeps the newest signal)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK unique | |
| signal_kind | text | `funding`, `yc_batch`, `hiring_post`, `launch`, `news` |
| signal_date | date | required; leads older than 60 days are not matched or shown |
| signal_summary | text | one line, at most 200 characters ("Raised a Series A") |
| source_url | text | http(s) link to the source, required |
| source | text | the feed that wrote it (`yc`, `hn`, `mock`, ...) |
| description, location | text null | what the company does, where; used for scoring |
| tags | text[] | at most 12 |
| founders | jsonb | `[{name, title}]`, names only, never addresses |
| is_active | boolean | |
| created_at, updated_at | timestamptz | |

**lead_matches** (T37: the user's company leads, like job_matches)
| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK | |
| lead_id | uuid FK | |
| score | numeric | 0 to 100 (`src/lib/leads/score.ts`) |
| reasons | text[] | at most 5 short reasons shown in the list |
| state | match_state | users may change only this column |
| matched_at | timestamptz | |
| PK | (user_id, lead_id) | `save_lead_matches` removes unsaved matches that no longer fit, unless the user wrote to that lead |

**recipient_load** (T37, service role only: no policy, no grant to users)
| Column | Type | Notes |
|---|---|---|
| email_hash | text PK | SHA-256 hex of the lowercased address; no address is stored |
| recent_sends | timestamptz[] | sends by any user in the last 30 days (kept trimmed); counted by a trigger when an email becomes `sent` |
| last_sent_at, updated_at | timestamptz | |

**public_tool_uses** (T44, migration 0035: uses of the free public tools; service role only)
| Column | Type | Notes |
|---|---|---|
| id | bigint | identity |
| tool | text | for example `ats_check` |
| ip_hash | text | SHA-256 of the network address (hex), never the address |
| created_at | timestamptz | rows older than 2 days are deleted by `use_public_tool` |

`use_public_tool(tool, ip_hash, limit, window_hours)` records one use and returns the uses left, or raises `public_tool_limited`. `hiring_list(ats, country, days, limit)` returns company name, `https://<domain>`, board, country and the count of active jobs posted in the window, for active boards that are not platform domains; no contacts. Both are service role only (migration 0035).

**sponsor_employers** (T43, migration 0034: public visa sponsorship records; service role only)
| Column | Type | Notes |
|---|---|---|
| country | text | `US` or `GB` |
| name_key | text | `employer_name_key(name)`; PK with country |
| display_name | text | the employer name as the record writes it |
| source | text | `us_dol_lca`, `us_uscis_hub`, `uk_register` |
| filings | int | certified H-1B cases, approvals, or UK worker routes in the latest import |
| last_seen | date | newest record date (UK: the import date); counts for 3 years |
| import_id | uuid | the import run; a later run replaces the counts |
| updated_at | timestamptz | |

Companies gain `sponsored_in text[]` (`US`, `GB`), set by a trigger on insert or rename and after each import (migration 0034).

**notification_preferences** (T42, migration 0033: one row per user, made with the candidate profile)
| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK, FK | |
| digest_enabled | boolean | default true; the user can change only this column |
| digest_last_sent_at | timestamptz null | set when `claim_digests` picks the user |
| unsubscribe_token | uuid unique | in the digest's unsubscribe link; not readable by the user's browser (column grant) |
| updated_at | timestamptz | |

**preview_requests** (T42, migration 0033: per-address count for the public preview; service role only)
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| ip_hash | text | SHA-256 hex of the network address; the address is never stored |
| created_at | timestamptz | rows older than a day are deleted by `preview_matches` |

**user_writing_rules** (T41, migration 0032: the user's own rules for drafts)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| kind | text | `sign_off`, `fact`, `avoid`, `subject_style`, `other` |
| text | text | one line, 1 to 300 characters |
| created_at, updated_at | timestamptz | |
| unique | (user_id, kind) | a new rule of a kind replaces the old one |

**user_target_companies** (T40, migration 0031: companies the user pasted under Outreach)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| input | text | what the user typed, trimmed, at most 300 characters |
| domain | text null | lowercase; filled from a known company when only a name was given |
| name | text null | one of domain and name is set |
| status | text | `pending` (being checked), `board_found`, `lead` (a recent, dated feed signal), `none` |
| board_id | uuid FK null | the company's board in `company_boards` |
| lead_id | uuid FK null | the company's lead in `company_leads` |
| checked_at, created_at | timestamptz | |
| unique | (user_id, domain or lower(name)) | |

**job_search_runs** (per-user search runs, also used to show progress)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| status | search_run_status | |
| trigger | text | `onboarding`, `manual`, `scheduled` |
| stage | text null | `searching` or `matching` while running, shown on the progress screen (migration 0015) |
| query | jsonb | the queries used |
| jobs_found | int | |
| matches_created | int | |
| error_code | text null | |
| started_at, finished_at | timestamptz null | |

**job_sync_runs** (global ingestion health)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| source | text | |
| started_at, finished_at | timestamptz | |
| fetched, inserted, updated, errors | int | one row per sweep per source; counts add up over the sweep's calls |
| deactivated | int | jobs retired because a fully read board no longer lists them |
| error_summary | text null | short reasons only, such as `board stripe: http_404`; at most 2,000 characters |

**job_sync_state** (where each source's sweep stands; service role only, migration 0014)
| Column | Type | Notes |
|---|---|---|
| source | text PK | adapter id |
| cursor | text null | where the next call continues; null at the start of a sweep |
| run_id | uuid FK null | the open `job_sync_runs` row; null between sweeps |
| sweep_started_at | timestamptz null | jobs of a finished board with `fetched_at` before this are retired |
| last_sweep_started_at, last_sweep_finished_at | timestamptz null | the next sweep starts `sweepIntervalMinutes` after the last start |
| claimed_at | timestamptz null | lock held by a running call; older than `lockMinutes` counts as dead |
| updated_at | timestamptz | |

**company_boards** (company job boards the crawl sources read; service role only, migration 0025, T35)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| ats | text | greenhouse, lever, ashby, workable, smartrecruiters or keka; unique with `token` |
| token | text | board name in the ATS URL (Keka: tenant subdomain) |
| portal | text null | Keka careers portal id (UUID) |
| region | text null | Lever `eu` instance |
| company_name, domain, country | text | domain lower case; country ISO alpha-2 |
| origin | text | `seed` (from `config/job-boards.ts`), `detected` or `manual` |
| status | text | `active` or `paused` (after `pauseAfterFailures` failed or empty checks; never deleted) |
| failures, job_count, last_checked_at | int, int, timestamptz | health of the last checks |

**company_candidates** (companies to check for a public ATS board; service role only, migration 0025, T35)
| Column | Type | Notes |
|---|---|---|
| domain | text PK | lower case; platform hosts (LinkedIn, ATS hosts, code and social sites) are never added |
| name, origin, country | text | origin `yc` or `job:<source>` |
| status | text | pending, checking (claimed), found, none, error; none and error are retried after `retryDays`, at most `maxAttempts` times |
| attempts, checked_at | int, timestamptz | |

**contact_lookup_usage** (global daily count of email-finder lookups; service role only, migration 0016)
| Column | Type | Notes |
|---|---|---|
| day | date PK | UTC day |
| count | int | lookups claimed that day; capped at `CONTACTS.lookupsPerDay` |

**job_query_cache** (which source queries ran recently; service role only, migration 0015)
| Column | Type | Notes |
|---|---|---|
| source | text | adapter id; primary key with `query_hash` |
| query_hash | text | SHA-256 of the normalised query |
| fetched_at | timestamptz | an identical query within `JOB_SEARCH.queryCacheHours` is not sent again |
| job_count | int | |

### 3.4 Apply directly

**direct_applications**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| job_id | uuid FK | |
| resume_id | uuid FK null | source resume used; set to null when that resume is deleted or replaced (migration 0011) |
| resume_snapshot | jsonb | copy of the source resume when the application was prepared: `original_filename`, `mime_type`, `parsed_text`, `structured`, `taken_at`. Written only by `create_direct_application`; users cannot update it (D-032) |
| status | direct_application_status | |
| tailored_resume | jsonb null | same shape as structured resume |
| cover_letter | text null | |
| ai_flags | jsonb null | validation flags `{version: 1, items: [{section, kind: number, name or skill, value, dismissed?}]}` (facts not found in source data); a number or name not dismissed blocks approval (migration 0019) |
| docs_approved_at | timestamptz null | set when the user approves the documents |
| pdf_resume_path | text null | generated PDFs in `documents` bucket |
| pdf_cover_letter_path | text null | |
| applied_at | timestamptz null | user-reported |
| failure_reason | text null | when preparation failed: one of `resume_not_structured`, `ai_failed`, `ai_disabled`, `internal`, `timeout` (check, migration 0018) |
| notes | text null | the user's own notes |
| processing_started_at | timestamptz null | queue claim marker for `prepare-application` |
| prepare_requested_at | timestamptz null | when the user last asked for this preparation; its month is the one refunded on failure (migration 0018) |
| prepare_attempts | int default 0 | times `prepare-application` claimed this preparation; reset on a restart (migration 0018) |
| Unique | (user_id, job_id) | |

### 3.5 Outreach

**outreach_messages**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| job_id | uuid FK null | the job; null for an email to a company lead (migration 0029) |
| lead_id | uuid FK null | the company lead (T37); exactly one of `job_id` and `lead_id` is set |
| contact_id | uuid FK | |
| type | outreach_type | `initial` or `followup` (T39) |
| parent_message_id | uuid FK null | the first email of the thread, for follow-ups |
| followup_step | smallint | 0 for a first email, 1 or 2 for a follow-up; checked together with `type` and `parent_message_id` (migration 0028) |
| attach_resume | boolean | set by service code when the email is written (from the user's setting); never on follow-ups (migration 0032) |
| attachment_path, attachment_name, attachment_bytes | text, text, int, null | the PDF stored at approval: a path in the user's own storage folder, a `.pdf` name, at most 2 MB; cleared when the email goes back to draft (migration 0032) |
| rfc_message_id | text null unique | the Message-ID header Doorstep wrote into the email, so a follow-up can name it in In-Reply-To and References (migration 0028) |
| due_at | timestamptz null | on a first email: when its next follow-up draft is due; kept by `claim_due_followups` (migration 0028) |
| subject | text | |
| body | text | user-edited final text (without footer) |
| status | outreach_status | |
| approved_at | timestamptz null | set only by the user's explicit approve action |
| scheduled_for | timestamptz null | |
| sent_at | timestamptz null | |
| gmail_message_id | text null | |
| gmail_thread_id | text null | |
| idempotency_key | text unique | prevents double sends |
| replied_at | timestamptz null | set when the user marks a reply (T39 step 1, `mark_outreach_replied`); automatic later (step 2) |
| bounced_at | timestamptz null | set when the user marks a bounce (`mark_outreach_bounced`, migration 0028) |
| error_code | text null | |
| error_detail | text null | no PII |
| ai_flags | jsonb null | honesty notes on the AI draft `{version: 1, items: [{section: subject or body, kind, value}]}`; shown in the editor, not blocking (migration 0020) |

**gmail_connections**
| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK, FK | |
| google_email | text | |
| refresh_token_encrypted | text | AES-256-GCM; never exposed to client roles |
| scopes | text[] | |
| connected_at | timestamptz | |
| revoked_at | timestamptz null | |

**suppression_list** (global do-not-contact)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| email | text unique | lowercase |
| reason | text | `opt_out`, `bounce`, `complaint`, `manual` |
| source | text | `optout_page`, `user_marked`, `system` |

**user_do_not_contact** (per-user list, V1.1)
| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK | |
| email | text | |
| PK | (user_id, email) | |

**optout_tokens**
| Column | Type | Notes |
|---|---|---|
| token | text PK | random, unguessable, unique per sent message |
| message_id | uuid FK | |
| used_at | timestamptz null | |

### 3.6 Billing and usage

**subscriptions**
| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK, FK | |
| stripe_customer_id | text unique | |
| stripe_subscription_id | text unique null | |
| plan | plan_tier | |
| status | subscription_status | |
| current_period_end | timestamptz null | |

**usage_counters**
| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK | |
| metric | text | `job_searches`, `tailored_applications`, `drafts_generated`, `outreach_sent`, `ats_checks`, `leads_unlocked` (migration 0026) |
| period_start | date | start of the billing or calendar month |
| count | int | |
| PK | (user_id, metric, period_start) | |

**webhook_events** (idempotency)
| Column | Type | Notes |
|---|---|---|
| id | text PK | Stripe event id |
| type | text | |
| processed_at | timestamptz | |

### 3.7 Platform

**notifications**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK | |
| type | text | for example `jobs_ready`, `application_ready`, `email_sent`, `email_failed` |
| title | text | |
| body | text | |
| link | text null | |
| read_at | timestamptz null | |

**audit_log**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| actor_id | uuid null | the user, or null for system |
| action | text | for example `gmail.connected`, `outreach.approved`, `application.prepared`, `application.marked_applied`, `account.deleted` |
| entity_type | text | |
| entity_id | text | |
| meta | jsonb | no PII or secrets |

**ops_alert_state** (migration 0024, service role only; RLS on, no policies)
| Column | Type | Notes |
|---|---|---|
| id | boolean PK | always `true`: one row |
| last_checked_at | timestamptz | end of the last alert window that was delivered |

## 4. Indexes (minimum)

- `jobs`: GIN on `search_vector`; btree on `posted_at desc`; unique on `dedupe_hash`; unique on (`source`, `source_job_id`); btree on (`route`), (`work_mode`), (`job_type`), (`experience_level`), (`country`).
- `job_matches`: (`user_id`, `state`, `score desc`); (`user_id`, `matched_at desc`).
- `job_matches`: (`user_id`, `score desc`, `job_id desc`) for the feed's relevance order and keyset (migration 0017).
- `job_search_runs`: (`status`, `started_at`); (`user_id`, `started_at desc`); partial unique on (`user_id`) where `status` in (`queued`, `running`): one active run per user (migration 0015).
- `companies`: unique `domain`; (`contact_lookup_status`).
- `contacts`: unique (`company_id`, `email`); btree on `email`.
- `outreach_messages`: (`user_id`, `status`, `scheduled_for`); (`contact_id`); unique `idempotency_key`; unique (`user_id`, `job_id`) where `status <> 'cancelled'` and `type = 'initial'` (one open email per job, migration 0020); unique `rfc_message_id` where not null; unique (`parent_message_id`, `followup_step`) where `type = 'followup'` (one follow-up per step); (`due_at`) where not null (migration 0028).
- `direct_applications`: (`user_id`, `status`); unique (`user_id`, `job_id`).
- `resumes`: partial unique on (`user_id`) where `is_primary`.
- `linkedin_imports`: partial unique on (`user_id`) where `is_active`.
- Migration 0024 (T32): foreign-key indexes on `ats_checks` (`job_id`), (`resume_id`); `direct_applications` (`job_id`), (`resume_id`); `job_sync_state` (`run_id`); `outreach_messages` (`parent_message_id`) where not null. Partial indexes for the alert summary: `job_search_runs` (`finished_at`) where failed; `job_sync_runs` (`finished_at`) and (`started_at`) where open; `companies` (`contact_looked_up_at`) where the lookup failed; `direct_applications` and `outreach_messages` (`updated_at`) where failed.

## 5. Row Level Security (RLS)

RLS is enabled on every table. Default deny. There is no admin policy anywhere.

| Table | Select | Insert | Update | Delete |
|---|---|---|---|---|
| profiles | own row | trigger only | own row except `plan` | cascade only |
| candidate_profiles | own | own | own | own |
| resumes, linkedin_imports, ats_checks | own | own | own | own |
| companies, jobs | any authenticated user | service role | service role | service role |
| contacts | only rows referenced by the user's own outreach messages or by jobs in the user's matches | service role | service role | service role |
| job_matches | own | service role | own (`state` only) | own |
| company_leads | leads in the user's own lead matches or own outreach emails | service role | service role | service role |
| lead_matches | own | service role | own (`state` only) | service role |
| recipient_load | none (service role only) | service role | service role | service role |
| user_target_companies | own | service role (`add_target_companies`, daily limit) | service role | own |
| user_writing_rules | own | own | own | own |
| public_tool_uses | none (service role only) | service role (`use_public_tool`) | none | service role |
| sponsor_employers | none (service role only) | service role (`import_sponsor_employers`) | service role | service role (`finish_sponsor_import`) |
| notification_preferences | own (not the token) | service role (made with the candidate profile) | own (`digest_enabled` only) | none (cascade with the account) |
| preview_requests | none (service role only) | service role (`preview_matches`) | service role | service role |
| job_search_runs | own | own, through a function that checks plan limits | service role | none |
| job_sync_runs, job_sync_state, job_query_cache, contact_lookup_usage, company_boards, company_candidates | none (service role only) | service role | service role | none |
| direct_applications | own | own (through a function that checks plan limits and creates status `preparing`) | own: edit content while `ready_for_review`, approve, mark applied, cancel (through functions that validate transitions) | own while not `applied` |
| outreach_messages | own | own (through a function; initial drafts are created by service code) | own, only while status is `draft` or `approved`, and only subject, body and allowed status transitions via a function | own, only `draft` |
| gmail_connections | own row, excluding `refresh_token_encrypted` (use a view or column privileges) | service role | service role | own (through a service function) |
| suppression_list, optout_tokens | service role only | service role | service role | service role |
| user_do_not_contact | own | own | own | own |
| subscriptions, usage_counters | own | service role | service role | service role |
| webhook_events | service role only | service role | service role | service role |
| notifications | own | service role | own (`read_at` only) | own |
| audit_log | none (service role only) | service role | none | none |

Important rules:
- Status changes that must not be forged by the client (for example `sent`, `ready_for_review`) are made only by the service role or security-definer functions.
- A user can set `approved` on an outreach message only through `approve_outreach()`, which checks ownership, `draft` status, plan limits, daily cap, contact `valid` status and the suppression list, and records `approved_at`.
- Users can only move `direct_applications` through allowed transitions: `ready_for_review` to `approved`, `approved` to `applied`, any non-`applied` state to `cancelled`.
- The opt-out page uses a server route with the service role, validates the token, and inserts into `suppression_list`. It never reveals whether an email exists elsewhere.
- Test every policy: a second test user must not read or change the first user's rows (see task T31). `scripts/test-migrations.py` already checks the main cases against an embedded Postgres.
- Client roles also have **column-level privileges**: users can update only the columns listed in `supabase/migrations/0007_rls.sql` (for example `job_matches.state`, `outreach_messages.subject` and `body`, `direct_applications.tailored_resume`, `cover_letter` and `notes`). `gmail_connections.refresh_token_encrypted` is not selectable by client roles. The `anon` role has no access to any table.
- `outreach_messages` has a database check: a message cannot be `approved`, `sending` or `sent` without `approved_at`.
- Hosted Supabase grants new objects in `public` to `anon` and `authenticated` by default. Migration 0010 removes those default privileges, so every new table, view or function starts with no client access: each migration must grant exactly what it needs (and nothing to `anon`). 0010 also pins `search_path` on every function.

## 6. Storage

One private bucket: `documents`.

| Prefix | Content | Read | Write |
|---|---|---|---|
| `{user_id}/resume/...` | uploaded resumes | owner | owner |
| `{user_id}/linkedin/...` | uploaded LinkedIn PDF or export | owner | owner |
| `{user_id}/generated/...` | generated tailored PDFs | owner (signed URL) | service role |

Limits: 5 MB per file. Allowed types: PDF and DOCX for resumes; PDF, ZIP and CSV for LinkedIn data. Validate type by content, not only by file extension. Always use short-lived signed URLs.

Uploads go straight from the browser to Storage (D-056), never through the web host. A Server Action checks the declared name and size and returns a signed upload token for `{user_id}/{resume|linkedin}/{upload_id}/{safe name}` (created under the user's session, so the insert policy applies). The browser uploads with the server's content type; the bucket's size limit (5 MB) and type list reject anything else. A second Server Action accepts only a path of that exact shape in the user's own folder, downloads the file, checks real size and content (the content must match the extension), then records the resume (the upload id becomes `resumes.id`) or imports the LinkedIn file and removes it. Upload folders with no resume row (an upload whose finish step never ran) are removed on the next successful upload of that kind.

## 7. Database functions and triggers

All functions below (except the two triggers) are executable by the **service role only**: client roles have no execute privilege. A Server Action authenticates the user, checks plan limits in TypeScript with `checkLimit()` (`src/config/plans.ts`, the single source of limits), then calls the function through the service-role client with the user's id. Trusted values (daily cap, spacing) are passed as parameters.

- `handle_new_user()` trigger on `auth.users` insert: creates `profiles` and `candidate_profiles`.
- `set_updated_at()` trigger on mutable tables.
- `request_job_search(user_id, trigger, limit, query)` (migration 0015): returns the user's active run if there is one (not counted again); otherwise inserts a queued run and, for `onboarding` and `manual`, counts it with `consume_usage(..., 'job_searches', limit)`. Returns null (and keeps nothing) when the plan limit is reached. `scheduled` runs are not counted.
- Per-user search (migration 0015, service role only): `get_search_input(user_id)` (search profile and preferences), `set_search_run_stage(run_id, stage)`, `query_cache_fresh(source, hash, minutes)` and `record_query_cache(source, hash, count)`, `search_candidate_jobs(terms text[], limit, max_age_days)` (full-text match of any term over active jobs posted within the age or undated, best rank first, description cut to 4,000 characters), `save_job_matches(run_id, matches jsonb)` (new matches inserted; an existing match keeps its state and gets the new score; returns the number inserted), `finish_job_search_run(run_id, status, jobs_found, matches_created, query, error_code)` (stores the result and adds a `jobs_ready` or `search_failed` notification; a failed run is refunded with `refund_search_usage(run_id)`; a scheduled run with no new matches sends nothing), `recover_stuck_search_runs(minutes)` (fails and refunds runs stuck in `running`; `recover_stuck_work` now uses it), `queue_scheduled_searches(hours, batch)` (queues a `scheduled` run for users with a ready search profile and no run in `hours`).
- `create_direct_application(job_id, resume_id)`: checks that the job's route is `direct_apply`, checks plan limit, inserts the row with status `preparing` and stores the `resume_snapshot` copy (also refreshed when a failed or cancelled application is prepared again).
- Preparation (migration 0018, service role only): `claim_application_preparations(limit, stuck_minutes, max_attempts)` first fails with `timeout` any row stuck past `stuck_minutes` that was already claimed `max_attempts` times, then claims the oldest `preparing` rows not being worked on (or stuck), counts the attempt and returns the job title, company, description and `resume_snapshot`; `complete_application_preparation(id, tailored_resume, cover_letter, ai_flags)` moves `preparing` to `ready_for_review` and adds an `application_ready` notification (bad input raises 22023); `fail_application_preparation(id, reason)` moves `preparing` to `failed`, refunds the use for the month of `prepare_requested_at` and adds an `application_failed` notification; both return false and change nothing for a row no longer `preparing`. `refund_usage(user_id, metric, period_start)` takes one off a counter, never below zero. `create_direct_application` also sets `prepare_requested_at` and resets `prepare_attempts` when it (re)starts a preparation. `claim_preparing_applications(n)` (0008) is no longer used.
- Review (migration 0019, service role only): `save_application_review(user_id, id, tailored_resume, cover_letter, ai_flags)` stores the user's edits with the refreshed flags in one statement, only while `ready_for_review` (returns false otherwise; bad input raises 22023); `open_application_flags(ai_flags)` counts number and name flags not dismissed; `approve_direct_application` (replaced) raises `open_flags` while that count is above zero.
- `approve_direct_application(id)` and `mark_applied(id)`: validate the transition and ownership.
- `approve_outreach(message_id)`: described in Section 5; since migration 0020 it also raises `gmail_not_connected` without an active Gmail connection.
- Drafts (migration 0020, service role only): `create_outreach_draft(user_id, job_id, contact_id, subject, body, ai_flags)` checks the job is an active Outreach job in the user's feed, the contact works at its company, is `valid` and is on neither do-not-contact list, and the subject is one line; a second open email for the job raises `draft_exists`. `unapprove_outreach(user_id, id)` moves `approved` back to `draft` (clears `approved_at` and `scheduled_for`); `skip_outreach(user_id, id)` moves `draft` or `approved` to `cancelled`. Neither touches an email that is `sending` or later.
- Opt-out (migration 0022, service role only): `confirm_optout(token)` puts the address of the token's email on `suppression_list`, sets `used_at` once, and cancels every `draft` or `approved` email to that address from any user (`error_code = recipient_opted_out`, `outreach_cancelled` notification); returns false for an unknown token; safe to repeat. Trigger `outreach_messages_block_suppressed` raises `email_blocked` when an email to a suppressed address is inserted as, or moved to, `approved` or `sending`.
- Billing (migration 0023, service role only): `ensure_stripe_customer(user_id, customer_id)` stores the user's Stripe customer once and returns the stored id (the first one if two requests raced). `apply_stripe_subscription(event_id, event_type, customer_id, subscription_id, plan, status, period_end)` inserts the event id into `webhook_events` and applies the subscription in the same transaction: `duplicate` for an event already applied, `unknown_customer` when no user has the customer, `stale` when a different subscription ends while the stored one is active or trialing, else `applied`. It sets `profiles.plan` to the plan while `active` or `trialing` and to `free` otherwise (no data is deleted), and adds a `billing_payment_failed` notification on entering `past_due` and `billing_restored` when `past_due` becomes active again.
- `increment_usage(user_id, metric)`: atomic upsert on `usage_counters`.
- `consume_usage(user_id, metric, limit)`: adds one only while this month's count is below `limit` (null means unlimited) and returns whether it did; the plan limit check and the count happen in one statement (migration 0013).
- `claim_queued_search_runs(n)`, `claim_preparing_applications(n)`, `claim_pending_companies(n)`: use `FOR UPDATE SKIP LOCKED` for the Edge Functions. (`claim_due_outreach` was dropped in migration 0021.)
- Sending (migration 0021, service role only): `claim_outreach_sends(limit, plan_caps, default_cap, min_spacing_minutes, window_start_hour, stuck_minutes)` first fails emails stuck in `sending` longer than `stuck_minutes` as `send_unknown`, then takes due `approved` emails (`FOR UPDATE SKIP LOCKED`, a per-user try-lock, at most one per user per call) and re-checks each: recipient `valid` and on neither do-not-contact list (else failed `recipient_blocked`), active Gmail connection (else `gmail_not_connected`), a plan that sends (else `plan_no_sending`), the daily cap (min of the user's setting and the plan, UTC day; full moves it to the next day's window) and spacing (too early moves it later), and the monthly limit through `consume_usage` (else `monthly_limit`); it creates or reuses the message's opt-out token and moves `approved` to `sending` (compare-and-set), returning the recipient, sender address and name, the encrypted refresh token and the token. `complete_outreach_send(id, key, gmail_message_id, thread_id)` sets `sent`; `fail_outreach_send(id, key, code, unknown)` sets `failed` (an unknown outcome is stored as `send_unknown` and keeps the count; otherwise the count is refunded; `gmail_auth` revokes the Gmail connection); `release_outreach_send(id, key, retry_minutes)` returns a temporarily refused email to `approved` and refunds; each changes only a row in `sending` with that idempotency key and adds an `outreach_sent` or `outreach_failed` notification. `retry_outreach(user_id, id)` moves the user's `failed` email back to `draft`.
- `finalize_company_lookup(company_id, status)`: stores the lookup result and sets `jobs.route` for the company's jobs (`outreach` if a valid contact exists, else `direct_apply`; jobs stay `pending` on `error`).
- Contact lookup (migration 0016, service role only): `claim_contact_lookups(batch, daily_cap, retry_minutes)` claims companies of matched active jobs whose lookup is pending (or failed more than `retry_minutes` ago), never more than is left of today's cap, counts them in `contact_lookup_usage` and returns up to 5 matched job titles per company as role hints; `save_company_lookup(company_id, contacts jsonb)` stores the cleaned contacts (never an address on `suppression_list`; a contact no longer returned is kept but set to `unknown`), sets the company `found` (a valid contact) or `not_found` and routes its jobs through `finalize_company_lookup`; `apply_known_routes()` routes pending jobs of companies already looked up and sends jobs without a company domain to `direct_apply` at once.
- `expire_pending_routes(max_hours)` (counts from the job's first match since migration 0016, because the sync refreshes `fetched_at`), `refresh_stale_lookups(ttl_days)`, `recover_stuck_work(search_minutes, prepare_minutes)`: housekeeping called by the Cron functions. Messages stuck in `sending` are never retried automatically.
- Global sync (migration 0014, service role only): `claim_sync_source(source, interval_minutes, lock_minutes)` locks a source and starts a sweep when due; `upsert_jobs(jobs jsonb)` inserts or refreshes jobs by (`source`, `source_job_id`) then `dedupe_hash` (an employer-board copy takes over an aggregator copy, never the reverse), links companies by domain, skips bad rows and returns counts; `record_sync_page(...)` adds a page to the run, retires missing jobs of a fully read board, moves the cursor and releases the lock; `expire_stale_jobs(days)` retires jobs no source returned for `days`.
- Company registry (migration 0025, T35, service role only): `list_company_boards()` (active boards in a stable order for the sync), `add_company_candidates(jsonb)`, `collect_employer_candidates(limit)` (employers of active Adzuna, Himalayas, Remote OK and HN jobs), `claim_company_candidates(batch, retry_days, max_attempts)`, `record_candidate_result(domain, status, board)`, `claim_boards_to_check(batch, days)` (Keka left out), `record_board_check(id, ok, job_count, pause_after)`; `is_platform_domain(domain)` keeps job boards and ATS hosts out of the queue.
- Alerts (migration 0024, service role only): `ops_alert_summary(sync_stuck_minutes default 360)` returns `{window_start, window_end, rows: [{kind, code, count}]}` for failures since `ops_alert_state.last_checked_at` (at most one day back): sync runs that finished with errors (code = source) or stayed open past the limit (`stuck`, counted once); failed search runs (`error_code`); contact lookups in error; failed preparations (`failure_reason`); failed emails (`error_code`, except the expected `recipient_blocked`, `gmail_not_connected`, `plan_no_sending`, `monthly_limit`); and, when pg_net is readable, Cron calls answered with HTTP 400 or more or no answer (kind `cron`). No ids or text. `ops_alert_mark_checked(until)` moves the window forward, never backwards or past now.
- `seed_dev_matches(user_id)`: development helper defined in `supabase/seed.sql` only.

- `job_feed(filters jsonb, after jsonb, limit)` (migration 0017): the jobs feed. Unlike the functions above it is executable by `authenticated` (not `anon`): it only reads, runs as the caller (SECURITY INVOKER, so RLS applies) and filters on `auth.uid()`. Returns `{items, next, counts}`: one page in relevance (`score desc, posted_at desc nulls last, job_id desc`) or newest order, a keyset cursor `{score, posted_at, job_id}` for the next page, and on the first page the tab counts within all filters except the category. Status `acted` lists jobs with an outreach message or application. `escape_like(text)` makes `%` and `_` in user text literal.

### Feed view

`public.user_feed` (migration 0009) joins `job_matches` and `jobs` for active jobs and is created with `security_invoker = true`, so RLS still applies. The jobs feed queries this one flat view to filter, search (`search_vector`) and sort. Users can select from it; `anon` cannot.

- Signal feeds (migration 0030, service role only): `ingest_company_leads(leads jsonb)` takes feed signals (company name, optional domain, kind, date, one-line summary, https link, source, details). A signal with a domain finds or creates the company by its lowercase domain; one without a domain attaches only to the single known company with exactly that name (case ignored) and never creates one. Each is saved through `upsert_company_lead`, so a company has one lead with its newest signal whichever feed sent it. A malformed signal (bad domain, no date, a non-http link) is skipped and counted, never fatal. Returns (saved, skipped). Index `companies_lower_name_idx` on `lower(name)`.

- Target companies (migration 0031, service role only): `add_target_companies(user, rows jsonb, daily_limit)` adds pasted companies, at most `daily_limit` new rows per UTC day (an advisory lock per user makes the count exact), skipping repeats, platform hosts and malformed domains; a careers link the server already checked arrives with its board, which is saved in `company_boards`; a domain is queued with `add_company_candidates` (origin `user`). Returns {added, duplicates, over_limit, invalid, pending}. `resolve_target_companies(user or null)` sets each row's status: a board for its domain, else a lead with a signal in the last 60 days (and a lead match "A company you added"), else `none` once the registry has checked it, else `pending`; a name-only row takes the domain of the one company with that name and that domain is queued. Called after adding, and by `refresh-company-boards` and `refresh-leads` for every user. `target_company_jobs(user, limit, max_age_days)` returns active jobs at the user's companies with a board (by domain or board name) for the matcher. `save_lead_matches` keeps lead matches of the user's own target companies.

## 8. Retention and deletion

- Account deletion: cancel any Stripe subscription (delete the Stripe customer; stop if that fails), delete storage objects, revoke the Gmail token, then delete the auth user (cascade removes rows). Keep only a minimal audit record without personal data (`action = account_deleted`, `entity_id = redacted`, `actor_id` null, flags only in `meta`); earlier audit rows of the user get `actor_id` null. Checked by `scripts/test-migrations.py`: no row with the user's id is left in any table.
- Suppression list entries are kept permanently (they protect recipients).
- Contacts: delete on request, and purge contacts with no reference after a retention period (value decided later, see PRD open questions).
- Jobs: mark inactive when expired; purge old inactive jobs without user actions after a retention period (decided later).
- Generated PDFs and tailored documents: kept while the account exists.

## 9. Future tables (not in V1)

`saved_searches` and `job_alerts`; `resume_versions`; `answer_memory` (reusable application answers); `email_replies` and `bounces` (when read access is added); `application_proofs`; `referrals` and `affiliates`; `employer_accounts` and `talent_pool_consents`; `feature_flags`; `notification_preferences`; `job_embeddings` (pgvector); `scraper_source_approvals` (records which scraping sources the founder has approved).
