// GENERATED from src/config/constants.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/** Caps, spacing, TTLs, scoring weights and file limits. No magic numbers elsewhere (docs/rules.md section 4). */

export const FILE_LIMITS = {
  maxUploadBytes: 5 * 1024 * 1024,
  resumeMimeTypes: [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  linkedinMimeTypes: ["application/pdf", "application/zip", "text/csv"],
} as const;

export const OUTREACH = {
  defaultDailySendCap: 15,
  maxDailySendCap: 200,
  minSpacingMinutes: 4,
  /** Hour of day (UTC) when the next sending window opens once a day is full. */
  sendWindowStartHourUtc: 9,
  draftMaxWords: 150,
  /** Upper bound for the draft model call (subject and body as JSON). */
  draftMaxTokens: 700,
  /** Emails one `send-outreach` call sends (Cron every 5 minutes; at most one per user per call). */
  sendsPerCall: 10,
  /** An email left in 'sending' this long is failed as send_unknown and never sent again. */
  sendStuckMinutes: 15,
  /** After a temporary failure before sending (Google unreachable, rate limit), try again after this long. */
  sendRetryMinutes: 10,
  /** Follow-up drafts are due this many days after the first email (T39); at most two follow-ups. */
  followupDays: [4, 8],
  /** Due follow-ups one `schedule-followups` call writes. */
  followupsPerCall: 10,
  /** A follow-up body is at most this many words. */
  followupMaxWords: 60,
  followupMaxTokens: 300,
} as const;

export const PREVIEW = {
  /** Previews one network address may run per hour, counted in the database (preview_matches). */
  perHour: 10,
  /** In-memory limit per server instance, per minute, in front of the database count. */
  perMinute: 5,
  /** Cookie holding the quiz answers until onboarding step 1 uses them. */
  cookieName: "doorstep_start",
  cookieDays: 7,
} as const;

export const PUBLIC_ATS = {
  /** Free public checks per network address per day (T44), counted in the database. */
  perDay: 3,
  /** In-memory limit per server instance, per minute. */
  perMinute: 3,
  /** Pasted resume text read, in characters. */
  maxResumeChars: 20_000,
  /** Pasted job description read, in characters. */
  maxJobChars: 12_000,
} as const;

export const DIGEST = {
  /** Users claimed per send-digest call. */
  batch: 50,
  /** Jobs listed in one digest email. */
  maxJobs: 10,
} as const;

export const OPTOUT = {
  /** Opt-out confirmations one network address may send per minute (rules.md section 10). */
  perMinute: 10,
} as const;

export const CONTACTS = {
  lookupTtlDays: 30,
  lookupsPerDay: 200,
  routePendingMaxHours: 24,
  /**
   * Companies one `lookup-contacts` call looks up (Cron calls it every minute; task T15). Three, so that
   * three slow Hunter lookups (search plus verifications, T36) still end inside the Edge Function's
   * 150-second wall-clock limit.
   */
  lookupsPerCall: 3,
  /** A failed lookup is tried again after this long. */
  errorRetryMinutes: 60,
  /** Most contacts kept per company from one lookup; valid ones first. */
  maxContactsPerCompany: 5,
  /** One company's whole lookup may take this long before it counts as failed. */
  providerTimeoutMs: 45_000,
  /** Hunter (task T36): addresses read by one Domain Search (the Free plan allows at most 10). */
  hunterSearchLimit: 10,
  /** Hunter: most addresses verified for one company before giving up (each costs a credit). */
  hunterMaxVerifications: 3,
  /** Hunter: timeout for one HTTP request (the verifier answers within 20 s, with 202 if unfinished). */
  hunterRequestTimeoutMs: 21_000,
  /** Hunter: no new verification starts after this much of a company's lookup has passed. */
  hunterVerifyBudgetMs: 15_000,
} as const;

/** Company leads: outreach to a company with a dated signal and no posted job (T37, D-058). */
export const LEADS = {
  /** A signal older than this is not shown and the lead is not matched. */
  maxSignalAgeDays: 60,
  /** Leads the matcher reads per search run, newest signal first. */
  candidateLimit: 300,
  minMatchScore: 30,
  maxMatchesPerRun: 40,
  /** Emails to one address from all Doorstep users in 30 days: ranked lower from here... */
  busyRecipientSends: 3,
  /** ...and never offered from here. */
  hiddenRecipientSends: 6,
  /** Signal feeds (T38): signals saved per database call. */
  feedChunkSize: 100,
  /** Hacker News "Who is hiring?" comment pages read per refresh (500 comments a page). */
  hnMaxPages: 2,
  /** Items read from one news feed per refresh. */
  newsMaxItems: 60,
  /** Product Hunt posts read per refresh. */
  productHuntPosts: 30,
  /** Points taken off a lead whose least-contacted person is busy. */
  busyPenalty: 15,
} as const;

/** The user's own target companies (task T40, D-067). */
export const TARGET_COMPANIES = {
  /** New companies a user may add per day (UTC). */
  freePerDay: 25,
  paidPerDay: 200,
  /** Entries read from one paste. */
  maxPerPaste: 50,
  maxInputChars: 300,
  /** Domains checked for a board while the user waits; the rest are checked by the registry within minutes. */
  inlineChecks: 3,
  /** Per request while the user waits (the registry's own checks use the normal timeout). */
  inlineTimeoutMs: 6_000,
  inlineMaxProbes: 8,
  /** Shown in the list. */
  listLimit: 200,
  /** Points added to a job from a company the user added. */
  jobBonus: 10,
  jobLimit: 200,
} as const;

export const JOB_SEARCH = {
  minMatchScore: 35,
  maxQueriesPerRun: 8,
  queryCacheHours: 6,
  runStuckMinutes: 15,
  pageSize: 25,
  /** Pages read from a query source (Adzuna) for one query. */
  maxSourcePages: 3,
  /** Jobs from the shared table scored for one user per run, best text match first (task T14). */
  candidateLimit: 500,
  /** Older postings are not offered to a new search. */
  maxCandidateAgeDays: 60,
  /** Most matches saved by one run; the best scores win. */
  maxMatchesPerRun: 200,
  /** Queued runs one `run-job-search` call processes (Cron calls it every minute). */
  runsPerCall: 3,
  /** Scheduled refresh: a user's search is repeated once the last one started this long ago. */
  scheduledRefreshHours: 24,
  scheduledBatch: 50,
  /** How often the progress screen asks for news while a search runs. */
  pollMs: 3_000,
  /** Manual "Refresh jobs" presses per minute (on top of the monthly plan limit). */
  refreshPerMinute: 3,
} as const;

/** Relevance score weights. They must add up to 100 (checked in tests). */
export const MATCH_WEIGHTS = {
  title: 35,
  skills: 25,
  location: 15,
  workMode: 5,
  jobType: 5,
  experience: 5,
  recency: 10,
} as const;

export const PREPARATION = {
  stuckAfterMinutes: 10,
  maxJobDescriptionChars: 12000,
  maxResumeChars: 20000,
  /** Applications tailored per prepare-application call (one LLM call each; the function has ~150 s). */
  applicationsPerCall: 2,
  /** Claims before a row that keeps getting stuck is failed (and refunded). */
  maxAttempts: 3,
  tailorMaxTokens: 3500,
  maxCoverLetterChars: 4000,
  maxSummaryChars: 1200,
  maxBulletChars: 400,
} as const;

export const DASHBOARD = {
  /** Latest items in each dashboard section. */
  recentItems: 5,
  /** Rows of each kind read to build the activity feed. */
  activityRows: 20,
  /** Events shown in Recent activity. */
  activityItems: 10,
} as const;

/**
 * Per-user limits per minute for actions that call the AI, read files or queue work (rules.md section 10,
 * reviewed in T31). Monthly plan limits still apply on top; these stop bursts and repeated paid calls.
 */
export const RATE_LIMITS = {
  outreachDraft: 6,
  outreachApprove: 20,
  applicationPrepare: 6,
  applicationRegenerate: 6,
  /** Signed upload tokens (resume and LinkedIn files, D-056); finishing an upload counts under its own scope. */
  uploadStart: 10,
  resumeUpload: 5,
  resumeRead: 5,
  linkedinImport: 5,
  targetCompanies: 5,
} as const;

export type RateLimitScope = keyof typeof RATE_LIMITS;

export const ACCOUNT = {
  /** Typed by the user to confirm account deletion (appflow.md 13). */
  deleteConfirmPhrase: "delete my account",
  /** Rows read per request while building an export. */
  exportPageSize: 1000,
  /** Upper bound of rows exported from one table. */
  exportMaxRowsPerTable: 50_000,
  /** Lifetime of the signed file links in an export, in seconds. */
  exportLinkSeconds: 60 * 60 * 24,
  /** Storage objects removed per request during deletion. */
  storageBatch: 100,
  exportsPerHour: 5,
  passwordChangesPerMinute: 5,
  deletionsPerHour: 3,
} as const;

export const NOTIFICATIONS = {
  /** Most recent notifications shown in the top bar bell. */
  bellLimit: 10,
} as const;

/** LLM call budgets (docs/rules.md section 8). */
export const AI = {
  timeoutMs: 45_000,
  /** Total tries for HTTP 429 and 5xx responses. Timeouts are not retried, to keep latency bounded. */
  maxTries: 3,
  backoffBaseMs: 500,
  defaultMaxTokens: 2000,
  defaultTemperature: 0.3,
  jsonTemperature: 0.1,
} as const;

/** Onboarding step 1 limits (task T07). */
export const PREFERENCES = {
  /** Also the TagInput default. */
  maxTags: 15,
  maxTagLength: 80,
  maxWorkAuthorizationLength: 120,
} as const;

/** LinkedIn import (task T10). */
export const LINKEDIN_IMPORT = {
  /** Same 5 MB cap as resumes; the export ZIP with only profile files is a few kilobytes. */
  maxUploadBytes: 5 * 1024 * 1024,
  maxUrlLength: 300,
} as const;

/** Resume text extraction and structuring (task T09). */
export const RESUME_PARSING = {
  /** Stored and sent to the model; a long resume is about 15,000 characters. */
  maxTextChars: 30_000,
  /** Fewer letters than this means a scanned image or an empty file. */
  minLetters: 50,
  maxPdfPages: 10,
  /** Shortest text accepted from the paste box. */
  minPastedChars: 100,
  structureMaxTokens: 4000,
} as const;

/** Job source adapters (task T12, docs/rules.md sections 7 and 17). */
export const JOB_SOURCES = {
  /** Per HTTP request. */
  timeoutMs: 20_000,
  /** Tries per request, counting the first; only 429 and 5xx are retried. */
  maxTries: 3,
  retryBaseDelayMs: 2_000,
  /** Pause the caller (sync or search) keeps between two requests to the same source. */
  politeDelayMs: 1_000,
  /** Lever returns at most this many postings per request; we page through the rest. */
  leverPageSize: 100,
  /** Adzuna results per request and the most pages read for one query. */
  adzunaPageSize: 50,
  adzunaMaxPages: 3,
  /** SmartRecruiters postings per request, and the newest pages read per company board (T34). */
  smartRecruitersPageSize: 20,
  smartRecruitersMaxPages: 5,
  /** Himalayas pages (20 jobs each) read per sweep; its data refreshes daily (T34). */
  himalayasMaxPages: 10,
  /** Hacker News comments per request; a monthly hiring thread has a few hundred (T34). */
  hnHitsPerPage: 500,
  /** Stored description length; longer postings are cut. */
  maxDescriptionChars: 20_000,
} as const;

/**
 * Company registry (task T35). `refresh-company-boards` runs every 5 minutes: it checks a few candidate
 * companies for a public ATS board and re-checks a few known boards. Each candidate costs at most
 * `maxProbesPerCandidate` GET requests.
 */
export const COMPANY_BOARDS = {
  candidatesPerCall: 5,
  maxProbesPerCandidate: 12,
  employerCandidatesPerCall: 200,
  boardsCheckedPerCall: 10,
  recheckDays: 7,
  pauseAfterFailures: 3,
  retryDays: 30,
  maxAttempts: 3,
} as const;

/**
 * Scheduled global job sync (task T13, Architecture.md 5.3). Cron calls `sync-jobs` every 10 minutes; each
 * call reads one page (one company board) per crawl source, so a call stays far inside the Edge Function
 * CPU limit. A full pass over every board is a "sweep"; a new sweep starts once the last one is this old.
 */
export const JOB_SYNC = {
  sweepIntervalMinutes: 180,
  /** A source claimed by a call that died is free again after this long. */
  lockMinutes: 5,
  /** Jobs sent to the database in one upsert call. */
  upsertBatchSize: 200,
  /** Jobs no source has returned for this long are marked inactive (covers search-only sources too). */
  staleAfterDays: 30,
} as const;

/** Scraper worker (task T29, rules.md section 17). Gated: nothing runs without a recorded approval. */
export const SCRAPER = {
  /** Pause between two requests to the same host unless an adapter or robots.txt asks for more. */
  defaultDelayMs: 5_000,
  /** No adapter may go faster than this. */
  minDelayMs: 2_000,
  /** A robots.txt Crawl-delay above this is capped (the source is simply read slowly). */
  maxCrawlDelayMs: 300_000,
  timeoutMs: 20_000,
  /** Larger pages are refused, not truncated. */
  maxResponseBytes: 2_000_000,
  maxRobotsBytes: 500_000,
  /** Tries for 429, 503 and other 5xx answers, counting the first. */
  maxTries: 3,
  retryBaseDelayMs: 5_000,
  /** A Retry-After longer than this counts as a block for this run. */
  maxRetryAfterMs: 600_000,
  /** A full pass over a scraped source at most once a day (an early stop on a block waits this long too). */
  sweepIntervalMinutes: 1_440,
  lockMinutes: 15,
  /** Pages one worker run reads from one source. */
  maxPagesPerRun: 20,
  maxTitleChars: 300,
  maxCompanyChars: 200,
  maxLocationChars: 200,
} as const;

/** ATS resume check (task T11). */
export const ATS = {
  /** Checks a user may start per minute (rules.md: ATS checks are rate limited). */
  perMinute: 5,
  /** Keywords taken from a job posting for the coverage check. */
  maxJobKeywords: 15,
  /** Job posting text read for keywords and sent to the model. */
  jobTextMaxChars: 12_000,
  /** Coverage at or above this share of job keywords earns full points. */
  fullCoverage: 0.7,
  /** Jobs offered in the "compare with a job" list. */
  jobChoices: 50,
  maxSuggestions: 5,
  maxSuggestionChars: 300,
  suggestionsMaxTokens: 1200,
} as const;

/** Resume storage (task T08). V1 keeps one resume: a new upload replaces the old one (D-031). */
export const RESUMES = {
  /** Upper bound for listing; normally there is one row, more only if removing an old one failed. */
  listLimit: 5,
  /** Signed download links are short-lived (docs/rules.md section 10). */
  signedUrlSeconds: 60,
  maxFileNameLength: 100,
} as const;
