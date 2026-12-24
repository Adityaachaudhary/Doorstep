// Copies the runtime-neutral job-source and matching code from src/ into supabase/functions/_shared/jobs/ for the
// Edge Functions (task T13), and a smaller set into worker/src/shared/ for the scraper worker (task T29), which
// runs on plain Node with type stripping (.mts files, explicit extensions, no packages). Deno cannot resolve the "@/" alias or extensionless imports, so imports are
// rewritten: "@/..." to the local copy, "./x" to "./x.ts", "zod" to the npm: specifier at the version in
// package.json. The generated files must not be edited by hand.
//
//   node scripts/build-edge-shared.mjs          write the copies
//   node scripts/build-edge-shared.mjs --check  exit 1 if a copy is missing or out of date (run by tests)

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "supabase", "functions", "_shared", "jobs");

/** Source file -> name of the copy. Add a file here when shared code starts to depend on it. */
const FILES = {
  "src/config/constants.ts": "constants.ts",
  "src/config/job-boards.ts": "job-boards.ts",
  "src/types/domain.ts": "domain.ts",
  "src/lib/text.ts": "text.ts",
  "src/lib/ai/retry.ts": "retry.ts",
  "src/lib/jobs-sources/types.ts": "types.ts",
  "src/lib/jobs-sources/normalize.ts": "normalize.ts",
  "src/lib/jobs-sources/http.ts": "http.ts",
  "src/lib/jobs-sources/greenhouse.ts": "greenhouse.ts",
  "src/lib/jobs-sources/lever.ts": "lever.ts",
  "src/lib/jobs-sources/adzuna.ts": "adzuna.ts",
  "src/lib/jobs-sources/board-crawl.ts": "board-crawl.ts",
  "src/lib/jobs-sources/ashby.ts": "ashby.ts",
  "src/lib/jobs-sources/workable.ts": "workable.ts",
  "src/lib/jobs-sources/smartrecruiters.ts": "smartrecruiters.ts",
  "src/lib/jobs-sources/keka.ts": "keka.ts",
  "src/lib/jobs-sources/himalayas.ts": "himalayas.ts",
  "src/lib/jobs-sources/remoteok.ts": "remoteok.ts",
  "src/lib/jobs-sources/hackernews.ts": "hackernews.ts",
  "src/lib/companies/ats-detect.ts": "companies-ats-detect.ts",
  "src/lib/companies/discovery.ts": "companies-discovery.ts",
  "src/lib/companies/registry.ts": "companies-registry.ts",
  "src/lib/companies/registry-store.ts": "companies-registry-store.ts",
  "src/lib/jobs-sources/mock.ts": "mock.ts",
  "src/lib/jobs-sources/dedupe.ts": "dedupe.ts",
  "src/lib/jobs-sources/catalog.ts": "catalog.ts",
  "src/lib/jobs-sources/sync.ts": "sync.ts",
  "src/lib/jobs-sources/sync-store.ts": "sync-store.ts",
  "src/lib/ai/schemas/profile.ts": "profile-schema.ts",
  "src/lib/matching/search-profile.ts": "search-profile.ts",
  "src/lib/matching/score.ts": "score.ts",
  "src/lib/matching/run-search.ts": "run-search.ts",
  "src/lib/leads/score.ts": "leads-score.ts",
  "src/lib/leads/feeds/types.ts": "leads-feed-types.ts",
  "src/lib/leads/feeds/yc.ts": "leads-feed-yc.ts",
  "src/lib/leads/feeds/hn.ts": "leads-feed-hn.ts",
  "src/lib/leads/feeds/news.ts": "leads-feed-news.ts",
  "src/lib/leads/feeds/producthunt.ts": "leads-feed-producthunt.ts",
  "src/lib/leads/feeds/catalog.ts": "leads-feed-catalog.ts",
  "src/lib/leads/ingest.ts": "leads-ingest.ts",
  "src/lib/leads/ingest-store.ts": "leads-ingest-store.ts",
  "src/lib/matching/search-store.ts": "search-store.ts",
  "src/lib/contacts/types.ts": "contacts-types.ts",
  "src/lib/contacts/mock.ts": "contacts-mock.ts",
  "src/lib/contacts/hunter.ts": "contacts-hunter.ts",
  "src/lib/contacts/clean.ts": "contacts-clean.ts",
  "src/lib/contacts/catalog.ts": "contacts-catalog.ts",
  "src/lib/contacts/lookup.ts": "contacts-lookup.ts",
  "src/lib/contacts/lookup-store.ts": "contacts-lookup-store.ts",
  "src/lib/errors.ts": "errors.ts",
  "src/lib/logger.ts": "logger.ts",
  "src/lib/ai/provider.ts": "ai-provider.ts",
  "src/lib/ai/chat-provider.ts": "chat-provider.ts",
  "src/lib/ai/groq-http.ts": "groq-http.ts",
  "src/lib/ai/prompts/shared.ts": "prompts-shared.ts",
  "src/lib/ai/prompts/application-tailor.ts": "prompts-application-tailor.ts",
  "src/lib/documents/resume-structure.ts": "resume-structure.ts",
  "src/lib/applications/tailor.ts": "applications-tailor.ts",
  "src/lib/applications/validate.ts": "applications-validate.ts",
  "src/lib/applications/prepare.ts": "applications-prepare.ts",
  "src/lib/applications/prepare-store.ts": "applications-prepare-store.ts",
  "src/config/plans.ts": "plans.ts",
  "src/lib/base64.ts": "base64.ts",
  "src/lib/gmail/crypto.ts": "gmail-crypto.ts",
  "src/lib/gmail/mime.ts": "gmail-mime.ts",
  "src/lib/gmail/send.ts": "gmail-send.ts",
  "src/lib/outreach/send.ts": "outreach-send.ts",
  "src/lib/outreach/send-store.ts": "outreach-send-store.ts",
  "src/lib/ai/prompts/outreach-followup.ts": "prompts-outreach-followup.ts",
  "src/lib/outreach/followup.ts": "outreach-followup.ts",
  "src/lib/outreach/followup-store.ts": "outreach-followup-store.ts",
  "src/lib/sponsors/import.ts": "sponsors-import.ts",
  "src/lib/digest/email.ts": "digest-email.ts",
  "src/lib/digest/mailer.ts": "digest-mailer.ts",
  "src/lib/digest/run.ts": "digest-run.ts",
  "src/lib/digest/store.ts": "digest-store.ts",
  "src/lib/observability/scrub.ts": "observability-scrub.ts",
  "src/lib/observability/envelope.ts": "observability-envelope.ts",
  "src/lib/observability/alerts.ts": "observability-alerts.ts",
};

/** The scraper worker's copies (T29): only what the sync and ingestion path needs. No zod, no packages. */
const WORKER_OUT = join(ROOT, "worker", "src", "shared");
const WORKER_FILES = Object.fromEntries(
  [
    "src/config/constants.ts",
    "src/types/domain.ts",
    "src/lib/text.ts",
    "src/lib/ai/retry.ts",
    "src/lib/logger.ts",
    "src/lib/jobs-sources/types.ts",
    "src/lib/jobs-sources/normalize.ts",
    "src/lib/jobs-sources/http.ts",
    "src/lib/jobs-sources/dedupe.ts",
    "src/lib/jobs-sources/sync.ts",
    "src/lib/jobs-sources/sync-store.ts",
    "src/lib/sponsors/import.ts",
  ].map((src) => [src, FILES[src].replace(/\.ts$/, ".mts")]),
);

function aliasesOf(files) {
  return Object.fromEntries(
    Object.entries(files).map(([src, out]) => ["@/" + src.replace(/^src\//, "").replace(/\.ts$/, ""), out]),
  );
}

function zodSpecifier() {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const version = pkg.dependencies?.zod;
  if (!version || !/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("package.json must pin an exact zod version");
  return `npm:zod@${version}`;
}

function rewrite(source, srcPath, zod, files) {
  const aliases = aliasesOf(files);
  const dir = dirname(srcPath);
  // Only real import and export statements (at the start of a line), not "from" inside a string.
  return source.replace(
    /^((?:import|export)\b[^;"]*?\bfrom\s+|import\s+)"([^"]+)"/gm,
    (match, lead, spec) => {
      if (spec === "zod") {
        if (!zod)
          throw new Error(`${srcPath}: the scraper worker has no packages; keep zod out of its files`);
        return `${lead}"${zod}"`;
      }
      if (spec.startsWith("@/")) {
        const out = aliases[spec];
        if (!out) throw new Error(`${srcPath}: "${spec}" is not in the copied set; add it to FILES`);
        return `${lead}"./${out}"`;
      }
      if (spec.startsWith("./") || spec.startsWith("../")) {
        const target = join(dir, spec + ".ts").replaceAll("\\", "/");
        const out = files[target];
        if (!out) throw new Error(`${srcPath}: "${spec}" is not in the copied set; add it to FILES`);
        return `${lead}"./${out}"`;
      }
      throw new Error(`${srcPath}: unsupported import "${spec}" (Edge Functions only get zod)`);
    },
  );
}

function build(files, zod) {
  const outputs = new Map();
  for (const [src, out] of Object.entries(files)) {
    const text = readFileSync(join(ROOT, src), "utf8").replace(/\r\n/g, "\n");
    const header = `// GENERATED from ${src} by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.\n`;
    outputs.set(out, header + rewrite(text, src, zod, files));
  }
  return outputs;
}

const check = process.argv.includes("--check");
const targets = [
  { dir: OUT, outputs: build(FILES, zodSpecifier()) },
  { dir: WORKER_OUT, outputs: build(WORKER_FILES, null) },
];
const problems = [];

for (const { dir, outputs } of targets) {
  if (check) {
    for (const [name, text] of outputs) {
      const path = join(dir, name);
      const current = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : null;
      if (current !== text) problems.push(current === null ? `missing ${name}` : `out of date ${name}`);
    }
    if (existsSync(dir)) {
      for (const name of readdirSync(dir)) if (!outputs.has(name)) problems.push(`not generated ${name}`);
    }
  } else {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of outputs) writeFileSync(join(dir, name), text);
    console.warn(`Wrote ${outputs.size} files to ${relative(ROOT, dir)}`);
  }
}
if (problems.length) {
  console.error(`Shared copies are stale (${problems.join(", ")}). Run: node scripts/build-edge-shared.mjs`);
  process.exit(1);
}
