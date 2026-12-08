import { getPublicEnv, getServerEnv, type ServerEnv } from "@/config/env";
import { GREENHOUSE_BOARDS, LEVER_BOARDS } from "@/config/job-boards";
import { logger } from "@/lib/logger";
import { createAdzunaSource } from "./adzuna";
import { createGreenhouseSource } from "./greenhouse";
import { doorstepUserAgent, type SourceHttpOptions } from "./http";
import { createLeverSource } from "./lever";
import { mockJobSource } from "./mock";
import type { JobSource } from "./types";

/**
 * Job source registry (task T12). A source runs only when its id is in JOB_SOURCES_ENABLED (and, for
 * Adzuna, its keys are set). Terms for each source are recorded in docs/Memory.md. Scraper adapters live
 * in worker/ and are gated separately (docs/rules.md section 17); none exists.
 */

export const SOURCE_IDS = ["greenhouse", "lever", "adzuna", "mock"] as const;

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

/** Builds the enabled sources. `env` and `http` can be injected in tests. */
export function buildSources(
  env: Pick<ServerEnv, "JOB_SOURCES_ENABLED" | "ADZUNA_APP_ID" | "ADZUNA_APP_KEY" | "ADZUNA_COUNTRY">,
  http: SourceHttpOptions,
): JobSource[] {
  const sources: JobSource[] = [];
  for (const id of new Set(parseList(env.JOB_SOURCES_ENABLED))) {
    switch (id) {
      case "greenhouse":
        sources.push(createGreenhouseSource({ boards: GREENHOUSE_BOARDS, http }));
        break;
      case "lever":
        sources.push(createLeverSource({ boards: LEVER_BOARDS, http }));
        break;
      case "adzuna":
        if (env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY) {
          sources.push(
            createAdzunaSource({
              appId: env.ADZUNA_APP_ID,
              appKey: env.ADZUNA_APP_KEY,
              country: env.ADZUNA_COUNTRY,
              http,
            }),
          );
        } else {
          logger.warn("jobs.source.not_configured", { id });
        }
        break;
      case "mock":
        sources.push(mockJobSource);
        break;
      default:
        logger.warn("jobs.source.unknown", { id });
    }
  }
  return sources;
}

export function getEnabledSources(): JobSource[] {
  return buildSources(getServerEnv(), { userAgent: doorstepUserAgent(getPublicEnv().NEXT_PUBLIC_APP_URL) });
}
