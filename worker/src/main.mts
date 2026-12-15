// Scraper worker entry (T29). Run on a schedule from the repository root:
//   node worker/src/main.mts                          (environment from the host)
//   node --env-file=.env.local worker/src/main.mts   (local)
// Exit code 0 when it ran or had nothing to do; 1 when the settings are wrong.
import { pathToFileURL } from "node:url";
import { ADAPTERS } from "./adapters/index.mts";
import { APPROVED_SCRAPER_SOURCES } from "./approvals.mts";
import { readWorkerConfig } from "./config.mts";
import { createPoliteFetcher, workerUserAgent } from "./fetcher.mts";
import { resolveAdapters } from "./gate.mts";
import { createRestRpcClient } from "./rpc.mts";
import { runScrapers } from "./runner.mts";
import { SCRAPER } from "./shared/constants.mts";
import { logger } from "./shared/logger.mts";
import { createSupabaseSyncStore } from "./shared/sync-store.mts";

export async function main(env: Record<string, string | undefined>): Promise<number> {
  const { config, problems } = readWorkerConfig(env);
  if (problems.length) {
    logger.error("scraper.config_invalid", { problems });
    return 1;
  }
  if (!config.enabled) {
    logger.info("scraper.disabled", { reason: "SCRAPER_SOURCES_ENABLED is empty" });
    return 0;
  }

  const gate = resolveAdapters(config.sourceIds, ADAPTERS, APPROVED_SCRAPER_SOURCES);
  for (const refusal of gate.refused) logger.warn("scraper.source_refused", refusal);
  if (gate.run.length === 0) {
    logger.info("scraper.nothing_to_run");
    return 0;
  }

  const rpc = createRestRpcClient(config.supabaseUrl, config.serviceKey);
  const userAgent = workerUserAgent(config.contactUrl);
  const results = await runScrapers({
    adapters: gate.run,
    storeFor: () =>
      createSupabaseSyncStore(rpc, {
        sweepIntervalMinutes: SCRAPER.sweepIntervalMinutes,
        lockMinutes: SCRAPER.lockMinutes,
      }),
    fetcherFor: (adapter) =>
      createPoliteFetcher({ userAgent, hosts: adapter.hosts, delayMs: adapter.delayMs }),
    maxPagesPerSource: config.maxPagesPerSource,
  });
  for (const result of results) {
    if (result.status === "blocked" || result.status === "failed")
      logger.warn("scraper.source_stopped", { ...result });
    else logger.info("scraper.source_run", { ...result });
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      logger.error("scraper.crashed", { name: (error as Error)?.name });
      process.exitCode = 1;
    },
  );
}
