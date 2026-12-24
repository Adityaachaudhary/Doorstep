# Doorstep: deployment runbook and launch checklist (T33)

Who this is for: the founder, deploying and launching Doorstep. Steps marked **Founder** need an account login, a secret or a legal or money decision, so Claude does not do them.

Hosting decision (D-055): the web app runs on **Vercel**. The current Supabase project (ref `yqndnwjfudlndsycsmrz`, ap-south-1) is production. Supabase also runs Edge Functions and Cron. The code uses no Vercel-only features, so it can move to another host later (Architecture.md section 12).

---

## 1. Known limits of the chosen plans

Checked 2026-12-15 against the Vercel and Supabase docs. Re-check before launch.

| Limit | Effect on Doorstep | What to do |
|---|---|---|
| Vercel Terms section 4: Hobby is "for your personal or non-commercial use" only | Doorstep charges through Stripe, so selling plans on Hobby is against Vercel's terms | **Founder decision** (open question 12): launch free or test users only on Hobby, move to Pro before taking payments, or pick another host |
| Vercel Functions: request body 4.5 MB by default | None: resume and LinkedIn files (up to 5 MB) go straight from the browser to Supabase Storage (D-056), so no request to Vercel carries a file | None |
| Vercel Functions: response body 4.5 MB unless streamed | "Export my data" returns one JSON file. Typical exports are far below this; a very large account could fail | Watch Sentry for `account.export_error`; stream the export if it happens |
| Vercel Hobby: function max duration 300 s, runtime logs kept 1 hour, the account can be paused when usage is exceeded | Long work already runs in Edge Functions, not on Vercel. Logs are short-lived, so Sentry is the error record | Set Sentry DSNs (section 3) |
| Vercel runs many function instances | Per-user rate limits (D-053) are kept in memory per instance, so on Vercel they are best-effort, not exact | Acceptable for launch; move them to the database or a shared store if abuse shows up |
| Vercel fair use: scrapers are never fair use | Scraping stays off (no approval recorded) and would run on a separate worker anyway | None |
| Supabase Free: no automatic backups | No restore point exists unless you make one | Manual backups (section 6), or Supabase Pro for daily backups |
| Supabase Free: project pauses after 1 week of low activity | Cron calls Edge Functions every minute, which counts as activity, so the project should stay awake once Cron runs | Keep Cron enabled |

## 2. Before the first deploy: clean the project (Founder)

The project was used for development. On 2026-12-15 it held 1 auth user, 12 jobs and 1 resume. Nothing is deleted without your say-so (rules.md: data deletion). Options:
- Delete the test user by signing in as them and using Settings > Delete account. That removes their rows, their stored files and any Stripe subscription. Deleting the user only from Supabase Dashboard > Authentication removes the rows but leaves their files in Storage.
- Jobs are shared catalogue rows from the sources; the 12 dev jobs can stay (the next sync updates or expires them) or be deleted in the SQL editor.

## 3. Environment variables

### Vercel (Project > Settings > Environment Variables, Production)

Copy every variable in `.env.example` with production values. Notes:
- `NEXT_PUBLIC_APP_URL`: the final https origin, for example `https://<your-domain>`, with no path.
- `GOOGLE_GMAIL_REDIRECT_URI`: exactly `NEXT_PUBLIC_APP_URL` + `/api/gmail/callback`.
- `STRIPE_*`: live-mode keys and live Price ids.
- `TOKEN_ENCRYPTION_KEY`: a **new** 32-byte base64 key (`openssl rand -base64 32`). The same value must be set as an Edge Function secret. If you change it later, every connected Gmail account must reconnect.
- `EMAIL_FINDER_PROVIDER`: `hunter` (not `mock`), with `HUNTER_API_KEY`.
- `JOB_SOURCES_ENABLED`: `greenhouse,lever` (add `adzuna` only with Adzuna's commercial licence).
- `SCRAPER_SOURCES_ENABLED` empty and `LINKEDIN_PROFILE_FETCH=disabled`.
- `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, and `SENTRY_ENVIRONMENT=production`, `NEXT_PUBLIC_SENTRY_ENVIRONMENT=production`.
- Mark `NEXT_PUBLIC_*` values as plain. Mark every other value as Sensitive.

Check them before deploying:

```
vercel env pull .env.production --environment=production
node scripts/check-prod-env.mjs .env.production
```

The checker prints variable names and problems only, never values, and exits with code 1 on any error. Delete `.env.production` afterwards; it holds secrets and must never be committed.

### Supabase Edge Function secrets (Dashboard > Edge Functions > Secrets)

`APP_URL` (same as `NEXT_PUBLIC_APP_URL`), `CRON_SECRET` (new random value), `GROQ_API_KEY`, `GROQ_MODEL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `EMAIL_FINDER_PROVIDER`, `HUNTER_API_KEY`, `JOB_SOURCES_ENABLED`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ADZUNA_COUNTRY` (only with Adzuna), `SENTRY_DSN`, `SENTRY_ENVIRONMENT=production`, `ALERT_WEBHOOK_URL`. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase.

## 4. Deploy steps

1. **Founder.** Vercel: import the GitHub repo. Framework Next.js; install `pnpm install --frozen-lockfile`; build `pnpm build`; Node 22 or later. Add the variables from section 3. Deploy.
2. **Founder.** Domain: add it in Vercel > Domains and set the DNS records Vercel shows. Then update `NEXT_PUBLIC_APP_URL`, `GOOGLE_GMAIL_REDIRECT_URI` and `APP_URL` to it and redeploy.
3. **Founder.** Supabase Auth > URL Configuration: Site URL = the app URL; Redirect URLs = `https://<your-domain>/**`. Turn on leaked-password protection (Auth > Settings).
4. **Founder.** Google Cloud: add the production origin and `https://<your-domain>/api/gmail/callback` to the OAuth client. Put the Terms and Privacy URLs on the consent screen. Submit the `gmail.send` scope for verification, or keep the app in Testing with listed test users (launch criterion 5).
5. **Founder.** Stripe live mode: create the Pro and Max Prices (D-062: monthly and 3-month, in INR and USD, eight in all; recurring every 1 month or every 3 months; amounts as in `src/config/plans.ts`) and put their ids in the `STRIPE_PRICE_<PLAN>_<CURRENCY>_<INTERVAL>` variables, then a webhook endpoint `https://<your-domain>/api/webhooks/stripe` with the events listed in section 8 of `Memory.md` (T25). Put its signing secret in `STRIPE_WEBHOOK_SECRET`. Turn on the Customer Portal.
6. Edge Functions: deploy `sync-jobs`, `run-job-search`, `lookup-contacts`, `prepare-application`, `send-outreach`, `schedule-followups`, `ops-alerts`, `refresh-company-boards` and `refresh-leads` (`supabase functions deploy <name>`, see `supabase/functions/README.md`). First run `node scripts/build-edge-shared.mjs --check`.
7. Cron: enable the `pg_cron` and `pg_net` extensions, create the two Vault secrets, then run `supabase/cron.example.sql` in the SQL editor (steps are at the top of that file).
8. Smoke check: `E2E_BASE_URL=https://<your-domain> pnpm exec playwright test tests/e2e/public.spec.ts tests/e2e/smoke.spec.ts`. These public tests create no data. The signed-in flows refuse to run against the production project by design.

## 5. Production end-to-end run (Founder, with Claude watching logs if wanted)

Use a real account of your own. Use a recipient you control for the email step.
1. Sign up, confirm email, finish onboarding (profile, resume, LinkedIn PDF).
2. Run a job search; matched jobs appear in both tabs.
3. Prepare an application for one Apply directly job; download the resume and cover letter PDFs.
4. Connect Gmail, approve one outreach draft to your own second address, and confirm it arrives once. Try the opt-out link in it.
5. Upgrade to Pro with a real card, check the plan changes, open the Customer Portal, cancel, refund yourself in Stripe.
6. Export your data and delete the account.
7. Check Sentry and the alert channel: no unexpected errors.

## 6. Backups (Supabase Free has none)

**Founder**, before launch and then weekly (or move to Supabase Pro for daily backups):
- Database: `pg_dump "<session pooler connection string>" --format=custom --no-owner --file doorstep-YYYYMMDD.dump`. The connection string is in Dashboard > Connect. Store the file encrypted and outside the repo: it holds user data.
- Storage: resume and generated PDF files are not in the database dump. Download the buckets, or accept that users would re-upload after a disaster.
- Test a restore once into a throwaway local Postgres.

## 7. Launch checklist (ImplementationPlan.md section 6)

Status on 2026-12-15. "Code done" means the code and tests exist; the item closes only when the founder's part is done.

| # | Criterion | Status | Remaining |
|---|---|---|---|
| 1 | Tasks T00 to T28 and T31 to T33 complete; T29 and T30 only if scraping approved | T00 to T28, T31, T32 done; T33 code done | Sections 2 to 6 of this file. T29 and T30 stay off (no approval) |
| 2 | A new user completes onboarding, matches, an application and an approved email unaided | Covered by the e2e flows (not run: no test project) | Section 5 run on production |
| 3 | RLS tests pass for every table | Pass locally (`scripts/test-migrations.py`, 391 checks) | None |
| 4 | No email without approval, to a suppressed address, over the cap, or twice | Enforced in the database and `send-outreach`; tested | None |
| 5 | Gmail verification approved, or launch limited to test users | Not started | Founder: section 4 step 4 |
| 6 | Terms, Privacy and opt-out live and reviewed by a lawyer | Pages live in code as templates (open question 11) | Founder: lawyer review, then replace the "pending review" texts |
| 7 | Stripe live mode works with webhooks verified | Code done, tested with test mode mocks | Founder: section 4 step 5, then section 5 step 5 |
| 8 | Light and dark themes pass design.md; accessibility checks pass | axe checks written for public pages (T31) | Run the smoke check in section 4 step 8 |
| 9 | Error tracking and log review in place | Code done (Sentry, ops-alerts) | Founder: DSNs, `ALERT_WEBHOOK_URL`, deploy `ops-alerts` |
| 10 | Scraping approved, documented and isolated, or off | Off; the env checker fails if it is turned on | None |

Sign-off: the founder ticks T33 in `Task.md` once every row above is closed and the section 5 run passes.
