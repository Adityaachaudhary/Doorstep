/**
 * Production environment check (task T33). Pure: it takes the variables as a plain object and returns
 * findings. A finding names the variable and the problem, never the value, so the output is safe to share.
 * Run it with `node scripts/check-prod-env.mjs <env file>` before a production deploy.
 *
 * No imports on purpose: the runner loads this file directly with Node's type stripping.
 */

export type EnvLevel = "error" | "warn";

export interface EnvFinding {
  level: EnvLevel;
  name: string;
  message: string;
}

export type EnvInput = Record<string, string | undefined>;

const SCRAPING_APPROVAL = "needs a recorded approval in docs/Memory.md; none is recorded, so leave it off";

function value(env: EnvInput, name: string): string {
  return (env[name] ?? "").trim();
}

function httpsUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function isLocalHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host.endsWith(".local");
}

function base64Bytes(raw: string): number {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 !== 0) return -1;
  const padding = raw.endsWith("==") ? 2 : raw.endsWith("=") ? 1 : 0;
  return (raw.length / 4) * 3 - padding;
}

function list(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/** Check the web app's variables for a production launch. Errors block the launch; warnings need a look. */
export function checkProductionEnv(env: EnvInput): EnvFinding[] {
  const findings: EnvFinding[] = [];
  const error = (name: string, message: string) => findings.push({ level: "error", name, message });
  const warn = (name: string, message: string) => findings.push({ level: "warn", name, message });
  const required = (name: string): string | null => {
    const v = value(env, name);
    if (!v) {
      error(name, "is missing");
      return null;
    }
    return v;
  };

  // App URL: the public https origin; Gmail, Stripe and opt-out links are built from it.
  let appOrigin: string | null = null;
  const appUrl = required("NEXT_PUBLIC_APP_URL");
  if (appUrl) {
    const url = httpsUrl(appUrl);
    if (!url) error("NEXT_PUBLIC_APP_URL", "must be an https URL");
    else if (isLocalHost(url.hostname)) error("NEXT_PUBLIC_APP_URL", "points to a local host");
    else if (url.pathname !== "/" || url.search || url.hash)
      error("NEXT_PUBLIC_APP_URL", "must be an origin with no path");
    else appOrigin = url.origin;
  }

  // Supabase.
  const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL");
  if (supabaseUrl) {
    const url = httpsUrl(supabaseUrl);
    if (!url || isLocalHost(url.hostname))
      error("NEXT_PUBLIC_SUPABASE_URL", "must be the hosted project's https URL");
  }
  const anonKey = required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");
  if (anonKey && serviceKey && anonKey === serviceKey) {
    error("SUPABASE_SERVICE_ROLE_KEY", "is the same as the anon key");
  }

  // AI.
  required("GROQ_API_KEY");
  required("GROQ_MODEL");

  // Stripe live mode (launch criterion 7).
  const stripeKey = required("STRIPE_SECRET_KEY");
  if (stripeKey && !/^(sk|rk)_live_/.test(stripeKey)) error("STRIPE_SECRET_KEY", "is not a live-mode key");
  const webhookSecret = required("STRIPE_WEBHOOK_SECRET");
  if (webhookSecret && !webhookSecret.startsWith("whsec_"))
    error("STRIPE_WEBHOOK_SECRET", "is not a webhook signing secret");
  // Monthly prices of both plans in both currencies are required (D-062); 3-month packs are optional.
  for (const plan of ["PRO", "MAX"]) {
    for (const currency of ["INR", "USD"]) {
      for (const interval of ["MONTH", "QUARTER"]) {
        const name = `STRIPE_PRICE_${plan}_${currency}_${interval}`;
        const price = interval === "MONTH" ? required(name) : value(env, name);
        if (price && !price.startsWith("price_")) error(name, "is not a Stripe Price id");
        if (!price && interval === "QUARTER") warn(name, "is not set: the 3-month pack is not offered");
      }
    }
  }
  const publishable = value(env, "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY");
  if (publishable && !publishable.startsWith("pk_live_"))
    warn("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "is not a live-mode key");

  // Google OAuth and Gmail.
  const clientId = required("GOOGLE_CLIENT_ID");
  if (clientId && !clientId.endsWith(".apps.googleusercontent.com"))
    error("GOOGLE_CLIENT_ID", "is not a Google OAuth client id");
  required("GOOGLE_CLIENT_SECRET");
  const redirect = required("GOOGLE_GMAIL_REDIRECT_URI");
  if (redirect && appOrigin && redirect !== `${appOrigin}/api/gmail/callback`) {
    error("GOOGLE_GMAIL_REDIRECT_URI", "must be NEXT_PUBLIC_APP_URL + /api/gmail/callback");
  }
  const tokenKey = required("TOKEN_ENCRYPTION_KEY");
  if (tokenKey && base64Bytes(tokenKey) !== 32)
    error("TOKEN_ENCRYPTION_KEY", "must be 32 bytes encoded as base64");

  // Contacts.
  const finder = value(env, "EMAIL_FINDER_PROVIDER").toLowerCase() || "mock";
  if (finder === "mock")
    error("EMAIL_FINDER_PROVIDER", "is the mock provider (it only finds .example addresses)");
  else if (finder === "none") warn("EMAIL_FINDER_PROVIDER", "is none: every job will be Apply directly");
  else if (finder === "hunter") {
    if (!value(env, "HUNTER_API_KEY")) error("HUNTER_API_KEY", "is missing for the Hunter email finder");
  } else error("EMAIL_FINDER_PROVIDER", "is not a known provider (mock, hunter or none)");

  // Job sources.
  const sources = list(value(env, "JOB_SOURCES_ENABLED") || "mock");
  if (sources.includes("mock")) error("JOB_SOURCES_ENABLED", "includes the mock source");
  if (sources.includes("adzuna")) {
    warn("JOB_SOURCES_ENABLED", "includes adzuna: a paid product needs Adzuna's commercial licence");
    if (!value(env, "ADZUNA_APP_ID") || !value(env, "ADZUNA_APP_KEY"))
      error("ADZUNA_APP_KEY", "adzuna is enabled without its keys");
  }

  // Gated scraping (launch criterion 10).
  if (list(value(env, "SCRAPER_SOURCES_ENABLED")).length > 0)
    error("SCRAPER_SOURCES_ENABLED", SCRAPING_APPROVAL);
  const linkedin = value(env, "LINKEDIN_PROFILE_FETCH").toLowerCase() || "disabled";
  if (linkedin !== "disabled") error("LINKEDIN_PROFILE_FETCH", SCRAPING_APPROVAL);

  // Error tracking (launch criterion 9).
  for (const name of ["SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN"]) {
    const dsn = value(env, name);
    if (!dsn) error(name, "is missing: error tracking is off");
    else if (!httpsUrl(dsn)) error(name, "is not an https DSN");
  }
  for (const name of ["SENTRY_ENVIRONMENT", "NEXT_PUBLIC_SENTRY_ENVIRONMENT"]) {
    if (value(env, name) && value(env, name) !== "production") warn(name, "is not production");
  }

  // Any remaining local value is a copy-paste from .env.local.
  for (const [name, raw] of Object.entries(env)) {
    if (!/^(NEXT_PUBLIC_|SUPABASE_|STRIPE_|GOOGLE_|GROQ_|SENTRY_)/.test(name)) continue;
    if (/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(raw ?? "") && !findings.some((f) => f.name === name)) {
      error(name, "points to a local host");
    }
  }

  return findings;
}

/** Plain-text report for the runner. Names only, never values. */
export function formatEnvReport(findings: EnvFinding[]): string {
  if (findings.length === 0) return "Production env check: OK, no problems found.";
  const errors = findings.filter((f) => f.level === "error");
  const warnings = findings.filter((f) => f.level === "warn");
  const lines = [`Production env check: ${errors.length} error(s), ${warnings.length} warning(s).`];
  for (const f of [...errors, ...warnings])
    lines.push(`  ${f.level === "error" ? "ERROR" : "WARN "} ${f.name} ${f.message}`);
  return lines.join("\n");
}
