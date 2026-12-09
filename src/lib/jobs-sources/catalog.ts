import { GREENHOUSE_BOARDS, LEVER_BOARDS } from "@/config/job-boards";
import { createAdzunaSource } from "./adzuna";
import { createGreenhouseSource } from "./greenhouse";
import type { SourceHttpOptions } from "./http";
import { createLeverSource } from "./lever";
import { mockJobSource } from "./mock";
import type { JobSource } from "./types";

/**
 * Builds the enabled job sources from plain settings (tasks T12 and T13). Runtime-neutral: the Next.js
 * server (registry.ts) and the `sync-jobs` Edge Function both use it. A source runs only when its id is
 * in the list (and, for Adzuna, its keys are set). Terms for each source are in docs/Memory.md. Scraper
 * adapters live in worker/ and are gated separately (docs/rules.md section 17); none exists.
 */

export const SOURCE_IDS = ["greenhouse", "lever", "adzuna", "mock"] as const;

export interface SourceSettings {
  JOB_SOURCES_ENABLED: string;
  ADZUNA_APP_ID?: string;
  ADZUNA_APP_KEY?: string;
  ADZUNA_COUNTRY: string;
}

export interface CatalogOptions {
  /** Called for ids that are unknown or not configured. Gets only the id, never a key. */
  warn?: (event: "jobs.source.unknown" | "jobs.source.not_configured", id: string) => void;
  /** The fixture source writes fake jobs; the shared database's sync never allows it. */
  allowMock?: boolean;
}

export function parseSourceList(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

export function buildSourceList(
  settings: SourceSettings,
  http: SourceHttpOptions,
  opts: CatalogOptions = {},
): JobSource[] {
  const warn = opts.warn ?? (() => {});
  const sources: JobSource[] = [];
  for (const id of new Set(parseSourceList(settings.JOB_SOURCES_ENABLED))) {
    switch (id) {
      case "greenhouse":
        sources.push(createGreenhouseSource({ boards: GREENHOUSE_BOARDS, http }));
        break;
      case "lever":
        sources.push(createLeverSource({ boards: LEVER_BOARDS, http }));
        break;
      case "adzuna":
        if (settings.ADZUNA_APP_ID && settings.ADZUNA_APP_KEY) {
          sources.push(
            createAdzunaSource({
              appId: settings.ADZUNA_APP_ID,
              appKey: settings.ADZUNA_APP_KEY,
              country: settings.ADZUNA_COUNTRY,
              http,
            }),
          );
        } else {
          warn("jobs.source.not_configured", id);
        }
        break;
      case "mock":
        if (opts.allowMock ?? true) sources.push(mockJobSource);
        else warn("jobs.source.unknown", id);
        break;
      default:
        warn("jobs.source.unknown", id);
    }
  }
  return sources;
}
