// Imports one public visa sponsorship file (task T43, D-070). Run each quarter from the repository root:
//   node --env-file=.env.local worker/src/import-sponsors.mts --file ./register.csv [--source uk_register]
// Sources: uk_register (GOV.UK register of licensed sponsors: workers, CSV), us_dol_lca (DOL H-1B disclosure
// data saved as CSV) and us_uscis_hub (USCIS H-1B Employer Data Hub CSV). Without --source the header row
// decides. Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Prints counts only.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { pathToFileURL } from "node:url";
import { createRestRpcClient } from "./rpc.mts";
import { logger } from "./shared/logger.mts";
import {
  CsvReader,
  SPONSOR_SOURCES,
  SponsorCollector,
  detectSource,
  type SponsorSource,
} from "./shared/sponsors-import.mts";

const BATCH = 2000;

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function main(argv: string[], env: Record<string, string | undefined>): Promise<number> {
  const file = arg(argv, "--file");
  const forced = arg(argv, "--source") as SponsorSource | undefined;
  const url = (env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!file) return fail("Pass --file with the CSV to import.");
  if (forced && !(forced in SPONSOR_SOURCES))
    return fail(`Unknown --source. Use ${Object.keys(SPONSOR_SOURCES).join(", ")}.`);
  if (!url.startsWith("https://") || !serviceKey)
    return fail("SUPABASE_URL (https) and SUPABASE_SERVICE_ROLE_KEY are needed.");

  const reader = new CsvReader();
  let collector: SponsorCollector | null = null;
  let records = 0;
  const take = (rows: string[][]) => {
    for (const row of rows) {
      if (!collector) {
        const source = forced ?? detectSource(row);
        if (!source) throw new Error("The header row is not one of the known sponsor files.");
        collector = new SponsorCollector(source, row);
        continue;
      }
      if (row.length === 1 && row[0] === "") continue;
      records += 1;
      collector.add(row);
    }
  };
  try {
    for await (const chunk of createReadStream(file, { encoding: "utf8" }))
      take(reader.push(chunk as string));
    take(reader.end());
  } catch (error) {
    return fail(error instanceof Error ? error.message : "The file could not be read.");
  }
  const done = collector as SponsorCollector | null;
  if (!done) return fail("The file is empty.");
  const meta = SPONSOR_SOURCES[done.source];
  const rows = done.result();
  if (rows.length === 0) return fail("No employer in the file counts as a sponsor; nothing was imported.");

  const rpc = createRestRpcClient(url, serviceKey);
  const importId = randomUUID();
  let saved = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const { data, error } = await rpc.rpc("import_sponsor_employers", {
      p_country: meta.country,
      p_source: done.source,
      p_import_id: importId,
      p_rows: rows.slice(i, i + BATCH),
    });
    if (error) return fail(`Import stopped at row ${i}: ${error.code}. Nothing was removed; run it again.`);
    saved += (data as { saved?: number } | null)?.saved ?? 0;
  }
  const { data, error } = await rpc.rpc("finish_sponsor_import", {
    p_country: meta.country,
    p_import_id: importId,
    p_drop_missing: meta.dropMissing,
  });
  if (error) return fail(`Matching companies failed: ${error.code}. Run the import again.`);
  const finish = (data ?? {}) as { removed?: number; companies_changed?: number };
  logger.info("sponsors.imported", {
    source: done.source,
    records,
    skipped: done.skipped,
    employers: rows.length,
    saved,
    removed: finish.removed ?? 0,
    companiesChanged: finish.companies_changed ?? 0,
  });
  return 0;
}

function fail(message: string): number {
  console.error(message);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2), process.env).then((code) => process.exit(code));
}
