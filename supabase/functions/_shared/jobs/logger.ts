// GENERATED from src/lib/logger.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Structured logger with PII redaction (docs/rules.md section 7 and 10).
 * Log event names and ids. Never log resume text, email bodies, tokens or full email addresses.
 */

type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const SENSITIVE_KEYS = /token|secret|password|authorization|cookie|body|resume|text|email|phone|key/i;

function redactEmail(value: string): string {
  return value.replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, "$1***@$2");
}

export function redact(fields: Fields): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SENSITIVE_KEYS.test(key)) {
      out[key] = "[redacted]";
    } else if (typeof value === "string") {
      out[key] = redactEmail(value).slice(0, 300);
    } else if (value instanceof Error) {
      out[key] = redactEmail(value.message).slice(0, 300);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** NODE_ENV where there is one; the Edge Functions (Deno) have no `process`, so this must not throw there. */
function nodeEnv(): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NODE_ENV;
}

function write(level: Level, event: string, fields: Fields = {}) {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...redact(fields) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else if (nodeEnv() !== "production" || level !== "debug") console.warn(line);
}

export const logger = {
  debug: (event: string, fields?: Fields) => write("debug", event, fields),
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  error: (event: string, fields?: Fields) => write("error", event, fields),
};
