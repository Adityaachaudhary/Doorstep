// GENERATED from src/config/job-boards.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Company job boards crawled by the public ATS adapters (task T12). Each entry is a company's own public
 * job board on Greenhouse or Lever: read-only endpoints those systems publish so the jobs can be shown
 * elsewhere (terms recorded in docs/Memory.md). Add or remove companies here only.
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
