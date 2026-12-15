import type { ScraperAdapter } from "./types.mts";

/**
 * Every adapter the worker knows (T30 adds them, one file per source in this folder). Being listed here does
 * not run an adapter: it also needs its id in SCRAPER_SOURCES_ENABLED and an entry in ../approvals.mts that
 * matches docs/Memory.md section 4.
 */
export const ADAPTERS: readonly ScraperAdapter[] = [];
