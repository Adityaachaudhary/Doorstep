// GENERATED from src/lib/logger.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Structured logger with PII redaction (docs/rules.md section 7 and 10).
 * Log event names and ids. Never log resume text, email bodies, tokens or full email addresses.
 */

type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const SENSITIVE_KEYS = /token|secret|password|authorization|cookie|body|resume|text|email|phone|key/i;

export function redactEmail(value: string): string {
  return value.replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, "$1***@$2");
}

/** Values are cut to this length; nested objects and arrays are redacted the same way, to this depth. */
const MAX_STRING = 300;
const MAX_DEPTH = 4;

function redactValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") return redactEmail(value).slice(0, MAX_STRING);
  if (value instanceof Error) return redactEmail(value.message).slice(0, MAX_STRING);
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[nested]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactValue(v, depth + 1));
  return redactFields(value as Fields, depth + 1);
}

/** User ids are logged as a short hash (Architecture.md 13): lines about one user can be grouped, not traced back. */
const USER_ID_KEYS = /^(user_?id|owner_?id)$/i;

/** FNV-1a, 32 bits. Not for security: user ids are random UUIDs and this only avoids printing them. */
export function hashUserId(value: unknown): string {
  const text = String(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `u_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function redactFields(fields: Fields, depth: number): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (SENSITIVE_KEYS.test(key)) out[key] = "[redacted]";
    else if (USER_ID_KEYS.test(key) && value != null) out[key] = hashUserId(value);
    else out[key] = redactValue(value, depth);
  }
  return out;
}

export function redact(fields: Fields): Fields {
  return redactFields(fields, 0);
}

/** NODE_ENV where there is one; the Edge Functions (Deno) have no `process`, so this must not throw there. */
function nodeEnv(): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NODE_ENV;
}

/** Receives every error log, already redacted (task T32: error tracking). Must not throw or log. */
export type ErrorReporter = (event: string, fields: Fields) => void;
let errorReporter: ErrorReporter | null = null;

/** Set once at startup (src/instrumentation.ts, Edge Functions); null turns reporting off. */
export function setErrorReporter(reporter: ErrorReporter | null): void {
  errorReporter = reporter;
}

function write(level: Level, event: string, fields: Fields = {}) {
  const safe = redact(fields);
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...safe });
  if (level === "error") {
    console.error(line);
    try {
      errorReporter?.(event, safe);
    } catch {
      // Reporting must never break the request that logged the error.
    }
  } else if (level === "warn") console.warn(line);
  // The logger is the one place that writes info lines; hosts read console.info as info, not as a warning.
  // eslint-disable-next-line no-console
  else if (nodeEnv() !== "production" || level !== "debug") console.info(line);
}

export const logger = {
  debug: (event: string, fields?: Fields) => write("debug", event, fields),
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  error: (event: string, fields?: Fields) => write("error", event, fields),
};
