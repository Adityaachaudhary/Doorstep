import { getServerEnv } from "@/config/env";
import { logger } from "@/lib/logger";
import { mockJobSource } from "./mock";
import type { JobSource } from "./types";

/**
 * Register new adapters here (one file per source). Real adapters are built in task T12 after the
 * founder has read each provider's terms. Scraper adapters live in worker/ and are gated (docs/rules.md section 17).
 */
const ADAPTERS: Record<string, JobSource> = {
  [mockJobSource.id]: mockJobSource,
};

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

export function getEnabledSources(): JobSource[] {
  const enabled = parseList(getServerEnv().JOB_SOURCES_ENABLED);
  const sources: JobSource[] = [];
  for (const id of enabled) {
    const adapter = ADAPTERS[id];
    if (adapter) sources.push(adapter);
    else logger.warn("jobs.source.unknown", { id });
  }
  return sources;
}
