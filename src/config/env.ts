import { z } from "zod";

/**
 * Environment access. Rules (docs/rules.md section 5): read process.env only in src/config and src/lib.
 * Values are validated lazily so the app can start (and pages can explain what is missing) before
 * every integration is configured. Use requireEnv() where a value is mandatory for a feature.
 */

const publicSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  GROQ_MODEL: z.string().min(1).optional(),
  STRIPE_SECRET_KEY: z.string().min(1).optional(),
  STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
  /**
   * Stripe Price ids (price_...), one per plan, currency and billing period (D-062). Prices live in Stripe;
   * `config/plans.ts` shows the same amounts. A combination left empty is not offered.
   */
  STRIPE_PRICE_PRO_INR_MONTH: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_PRO_INR_QUARTER: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_PRO_USD_MONTH: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_PRO_USD_QUARTER: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_MAX_INR_MONTH: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_MAX_INR_QUARTER: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_MAX_USD_MONTH: z
    .string()
    .regex(/^price_/)
    .optional(),
  STRIPE_PRICE_MAX_USD_QUARTER: z
    .string()
    .regex(/^price_/)
    .optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_GMAIL_REDIRECT_URI: z.string().url().optional(),
  TOKEN_ENCRYPTION_KEY: z.string().min(1).optional(),
  EMAIL_FINDER_PROVIDER: z.string().default("mock"),
  EMAIL_FINDER_API_KEY: z.string().optional(),
  /** Hunter (task T36), used when EMAIL_FINDER_PROVIDER=hunter. Server and Edge Functions only. */
  HUNTER_API_KEY: z.string().min(1).optional(),
  JOB_SOURCES_ENABLED: z.string().default("mock"),
  SCRAPER_SOURCES_ENABLED: z.string().default(""),
  /** Adzuna job search API (T12). Free keys are for evaluation; a paid product needs Adzuna's licence. */
  ADZUNA_APP_ID: z.string().min(1).optional(),
  ADZUNA_APP_KEY: z.string().min(1).optional(),
  /** Adzuna country sites, comma-separated, for example "in" or "in,gb,us,ca,de" (T34). */
  ADZUNA_COUNTRY: z
    .string()
    .regex(/^[a-z]{2}(,[a-z]{2})*$/)
    .default("in"),
  LINKEDIN_PROFILE_FETCH: z.enum(["disabled", "provider", "worker"]).default("disabled"),
  LINKEDIN_PROVIDER_API_KEY: z.string().optional(),
});

export type PublicEnv = z.infer<typeof publicSchema>;
export type ServerEnv = z.infer<typeof serverSchema>;

/** Literal references are required so Next.js can inline NEXT_PUBLIC_* values in client bundles. */
function readPublicRaw() {
  return {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
  };
}

export function isSupabaseConfigured(): boolean {
  const raw = readPublicRaw();
  return Boolean(raw.NEXT_PUBLIC_SUPABASE_URL && raw.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function getPublicEnv(): PublicEnv {
  const parsed = publicSchema.safeParse(readPublicRaw());
  if (!parsed.success) {
    throw new Error(
      "Missing or invalid public environment variables. Copy .env.example to .env.local and set " +
        "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }
  return parsed.data;
}

export function getServerEnv(): ServerEnv {
  const raw = Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, v === "" ? undefined : v]));
  const parsed = serverSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("Invalid server environment variables. Check .env.local against .env.example.");
  }
  return parsed.data;
}

/** Return a mandatory server variable or throw a clear error naming it. */
export function requireEnv<K extends keyof ServerEnv>(name: K): NonNullable<ServerEnv[K]> {
  const value = getServerEnv()[name];
  if (value === undefined || value === null || value === "") {
    throw new Error(`Environment variable ${String(name)} is required for this feature. See .env.example.`);
  }
  return value as NonNullable<ServerEnv[K]>;
}

/** Error tracking settings (task T32). Never throws: a bad value turns that setting off instead of the app. */
export interface ObservabilityEnv {
  /** Sentry DSN; reporting is off without one. */
  dsn: string | undefined;
  /** "production", "preview" or "development"; defaults to NODE_ENV. */
  environment: string;
  /** Share of requests traced for performance, 0 to 1. Default 0 (errors only). */
  tracesSampleRate: number;
}

function sampleRate(value: string | undefined): number {
  const rate = Number(value);
  return Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0;
}

/** Server side: SENTRY_DSN, SENTRY_ENVIRONMENT, SENTRY_TRACES_SAMPLE_RATE. */
export function readObservabilityEnv(): ObservabilityEnv {
  return {
    dsn: process.env.SENTRY_DSN?.trim() || undefined,
    environment: process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || "development",
    tracesSampleRate: sampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE),
  };
}

/** Browser side. Literal references so Next.js inlines them into the client bundle. */
export function readPublicObservabilityEnv(): ObservabilityEnv {
  return {
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || "development",
    tracesSampleRate: sampleRate(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
  };
}
