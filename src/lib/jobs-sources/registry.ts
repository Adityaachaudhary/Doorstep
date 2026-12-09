import { getPublicEnv, getServerEnv, type ServerEnv } from "@/config/env";
import { logger } from "@/lib/logger";
import { buildSourceList } from "./catalog";
import { doorstepUserAgent, type SourceHttpOptions } from "./http";
import type { JobSource } from "./types";

/** Job sources for the Next.js server. The list itself is built in catalog.ts (shared with Edge Functions). */

export { SOURCE_IDS } from "./catalog";

/** Builds the enabled sources. `env` and `http` can be injected in tests. */
export function buildSources(
  env: Pick<ServerEnv, "JOB_SOURCES_ENABLED" | "ADZUNA_APP_ID" | "ADZUNA_APP_KEY" | "ADZUNA_COUNTRY">,
  http: SourceHttpOptions,
): JobSource[] {
  return buildSourceList(env, http, { warn: (event, id) => logger.warn(event, { id }) });
}

export function getEnabledSources(): JobSource[] {
  return buildSources(getServerEnv(), { userAgent: doorstepUserAgent(getPublicEnv().NEXT_PUBLIC_APP_URL) });
}
