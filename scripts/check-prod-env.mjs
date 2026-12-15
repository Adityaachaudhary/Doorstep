// Production env check (T33). Prints variable NAMES and problems only, never values.
// Usage:
//   node scripts/check-prod-env.mjs .env.production   (a file pulled from the host, e.g. `vercel env pull`)
//   node scripts/check-prod-env.mjs                    (checks the current shell's environment)
// Exit code 1 when any error is found. Needs Node 22.18+ (runs the TypeScript checker directly).
import { readFileSync } from "node:fs";

// Node warns that the .ts module has no "type" in package.json; that warning is noise here.
process.removeAllListeners("warning");
const { checkProductionEnv, formatEnvReport } = await import("../src/lib/deploy/prod-env.ts");

function parseEnvFile(text) {
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let val = match[2];
    const quote = val[0];
    if ((quote === '"' || quote === "'") && val.lastIndexOf(quote) > 0) {
      val = val.slice(1, val.lastIndexOf(quote));
    } else if (val.startsWith("#")) {
      val = "";
    } else {
      val = val.replace(/\s+#.*$/, "").trim();
    }
    env[match[1]] = val;
  }
  return env;
}

const file = process.argv[2];
let env;
if (file) {
  try {
    env = parseEnvFile(readFileSync(file, "utf8"));
  } catch {
    console.error(`Cannot read ${file}.`);
    process.exit(2);
  }
} else {
  env = { ...process.env };
}

const findings = checkProductionEnv(env);
const report = formatEnvReport(findings);
if (findings.some((f) => f.level === "error")) {
  console.error(report);
  process.exit(1);
}
console.warn(report);
