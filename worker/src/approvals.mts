/**
 * Per-source scraping approvals (rules.md section 17). Each entry MUST match a row in docs/Memory.md
 * section 4 (a unit test checks this). The founder's 2026-12-15 approval covers the worker foundation (T29)
 * only, not any site, so this list is empty: no source can run until one is approved with legal advice noted.
 */
export interface ScraperApproval {
  /** The adapter id. */
  id: string;
  /** YYYY-MM-DD, as in Memory.md. */
  approvedOn: string;
  /** Who gave the legal advice and when, in short. Required: an entry without it does not count. */
  legalAdvice: string;
}

export const APPROVED_SCRAPER_SOURCES: readonly ScraperApproval[] = [];
