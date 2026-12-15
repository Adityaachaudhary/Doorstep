// GENERATED from src/lib/jobs-sources/catalog.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import {
  ASHBY_BOARDS,
  GREENHOUSE_BOARDS,
  KEKA_BOARDS,
  LEVER_BOARDS,
  SMARTRECRUITERS_BOARDS,
  WORKABLE_BOARDS,
} from "./job-boards.ts";
import { createAdzunaSource, parseCountries } from "./adzuna.ts";
import { createAshbySource } from "./ashby.ts";
import { createGreenhouseSource } from "./greenhouse.ts";
import { createHackerNewsSource } from "./hackernews.ts";
import { createHimalayasSource } from "./himalayas.ts";
import type { SourceHttpOptions } from "./http.ts";
import { createKekaSource } from "./keka.ts";
import { createLeverSource } from "./lever.ts";
import { mockJobSource } from "./mock.ts";
import { createRemoteOkSource } from "./remoteok.ts";
import { createSmartRecruitersSource } from "./smartrecruiters.ts";
import { createWorkableSource } from "./workable.ts";
import type { JobSource } from "./types.ts";

/**
 * Builds the enabled job sources from plain settings (tasks T12 and T13). Runtime-neutral: the Next.js
 * server (registry.ts) and the `sync-jobs` Edge Function both use it. A source runs only when its id is
 * in the list (and, for Adzuna, its keys are set). Terms for each source are in docs/Memory.md. Scraper
 * adapters live in worker/ and are gated separately (docs/rules.md section 17); none exists.
 */

export const SOURCE_IDS = [
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "smartrecruiters",
  "keka",
  "himalayas",
  "remoteok",
  "hackernews",
  "adzuna",
  "mock",
] as const;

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
      case "ashby":
        sources.push(createAshbySource({ boards: ASHBY_BOARDS, http }));
        break;
      case "workable":
        sources.push(createWorkableSource({ boards: WORKABLE_BOARDS, http }));
        break;
      case "smartrecruiters":
        sources.push(createSmartRecruitersSource({ boards: SMARTRECRUITERS_BOARDS, http }));
        break;
      case "keka":
        sources.push(createKekaSource({ boards: KEKA_BOARDS, http }));
        break;
      case "himalayas":
        sources.push(createHimalayasSource({ http }));
        break;
      case "remoteok":
        sources.push(createRemoteOkSource({ http }));
        break;
      case "hackernews":
        sources.push(createHackerNewsSource({ http }));
        break;
      case "adzuna":
        if (settings.ADZUNA_APP_ID && settings.ADZUNA_APP_KEY) {
          sources.push(
            createAdzunaSource({
              appId: settings.ADZUNA_APP_ID,
              appKey: settings.ADZUNA_APP_KEY,
              countries: parseCountries(settings.ADZUNA_COUNTRY),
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
