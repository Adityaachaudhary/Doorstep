import { SCRAPER } from "./shared/constants.mts";
import { parseEnabledIds } from "./gate.mts";

/**
 * Worker settings from the environment. With SCRAPER_SOURCES_ENABLED empty nothing else is read or needed:
 * the worker exits without contacting any site or the database.
 */

export type WorkerConfig =
  | { enabled: false }
  | {
      enabled: true;
      sourceIds: string[];
      supabaseUrl: string;
      serviceKey: string;
      contactUrl: string;
      maxPagesPerSource: number;
    };

function https(value: string | undefined): string | null {
  try {
    const url = new URL((value ?? "").trim());
    return url.protocol === "https:" ? url.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

/** Problems are variable names and rules only, never values. */
export function readWorkerConfig(env: Record<string, string | undefined>): {
  config: WorkerConfig;
  problems: string[];
} {
  const sourceIds = parseEnabledIds(env.SCRAPER_SOURCES_ENABLED);
  if (sourceIds.length === 0) return { config: { enabled: false }, problems: [] };

  const problems: string[] = [];
  const supabaseUrl = https(env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL);
  if (!supabaseUrl) problems.push("SUPABASE_URL must be the project's https URL");
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!serviceKey) problems.push("SUPABASE_SERVICE_ROLE_KEY is missing");
  // Named in the user agent so a site owner can see who is reading and how to reach us.
  const contactUrl = https(env.SCRAPER_CONTACT_URL);
  if (!contactUrl)
    problems.push(
      "SCRAPER_CONTACT_URL must be an https page that says who runs the bot and how to reach them",
    );
  const pagesRaw = (env.SCRAPER_MAX_PAGES ?? "").trim();
  const pages = pagesRaw ? Number(pagesRaw) : SCRAPER.maxPagesPerRun;
  if (!Number.isInteger(pages) || pages < 1 || pages > 200)
    problems.push("SCRAPER_MAX_PAGES must be a whole number from 1 to 200");

  if (problems.length || !supabaseUrl || !contactUrl) return { config: { enabled: false }, problems };
  return {
    config: { enabled: true, sourceIds, supabaseUrl, serviceKey, contactUrl, maxPagesPerSource: pages },
    problems,
  };
}
