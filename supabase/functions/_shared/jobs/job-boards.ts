// GENERATED from src/config/job-boards.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Company job boards crawled by the public ATS adapters (tasks T12 and T34). Each entry is a company's own
 * public job board on Greenhouse, Lever, Ashby, Workable, SmartRecruiters or Keka: read-only endpoints
 * those systems publish so the jobs can be shown elsewhere (terms recorded in docs/Memory.md). Add or
 * remove companies here only. T35 moves these lists into a database table that fills itself.
 *
 * Checked on 2026-12-09: every token below returned open jobs. A board that later disappears is skipped
 * and counted as an error in job_sync_runs; it does not stop the others.
 */

export interface JobBoard {
  /** Board token (Greenhouse) or site name (Lever), as it appears in the board's URL. */
  token: string;
  /** Shown when the source does not name the company. */
  company: string;
  /** Company website, used later for contact lookups. */
  domain?: string;
  /** Lever has a separate EU instance. */
  region?: "global" | "eu";
  /** Keka only: the careers portal id in the embed URL (`/careers/api/embedjobs/default/active/{portal}`). */
  portal?: string;
}

export const GREENHOUSE_BOARDS: JobBoard[] = [
  { token: "groww", company: "Groww", domain: "groww.in" },
  { token: "stripe", company: "Stripe", domain: "stripe.com" },
  { token: "airbnb", company: "Airbnb", domain: "airbnb.com" },
  { token: "figma", company: "Figma", domain: "figma.com" },
  { token: "databricks", company: "Databricks", domain: "databricks.com" },
  { token: "gitlab", company: "GitLab", domain: "gitlab.com" },
  { token: "cloudflare", company: "Cloudflare", domain: "cloudflare.com" },
  { token: "discord", company: "Discord", domain: "discord.com" },
  { token: "duolingo", company: "Duolingo", domain: "duolingo.com" },
];

export const LEVER_BOARDS: JobBoard[] = [
  { token: "cred", company: "CRED", domain: "cred.club" },
  { token: "paytm", company: "Paytm", domain: "paytm.com" },
  { token: "zeta", company: "Zeta", domain: "zeta.tech" },
  { token: "palantir", company: "Palantir", domain: "palantir.com" },
  { token: "spotify", company: "Spotify", domain: "spotify.com" },
];

/** Ashby public job boards (T34). Checked on 2026-12-15: every token returned open jobs. */
export const ASHBY_BOARDS: JobBoard[] = [
  { token: "sarvam", company: "Sarvam AI", domain: "sarvam.ai" },
  { token: "ramp", company: "Ramp", domain: "ramp.com" },
  { token: "linear", company: "Linear", domain: "linear.app" },
  { token: "cohere", company: "Cohere", domain: "cohere.com" },
  { token: "openai", company: "OpenAI", domain: "openai.com" },
];

/** Workable public job boards (T34). Checked on 2026-12-15. */
export const WORKABLE_BOARDS: JobBoard[] = [
  { token: "huggingface", company: "Hugging Face", domain: "huggingface.co" },
];

/** SmartRecruiters public postings (T34). The token is the company identifier. Checked on 2026-12-15. */
export const SMARTRECRUITERS_BOARDS: JobBoard[] = [
  { token: "BoschGroup", company: "Bosch", domain: "bosch.com" },
];

/**
 * Keka careers portals (T34), common with Indian companies. The token is the tenant subdomain
 * (`{token}.keka.com`). Keka's robots.txt disallows `/` but allows `/careers/`, which is all this reads.
 * Checked on 2026-12-15.
 */
export const KEKA_BOARDS: JobBoard[] = [
  { token: "hr", company: "Keka", domain: "keka.com", portal: "24040a7e-a7c5-47a5-9cd5-019962c66385" },
];
