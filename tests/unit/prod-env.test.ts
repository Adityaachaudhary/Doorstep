import { describe, expect, it } from "vitest";
import { checkProductionEnv, formatEnvReport, type EnvInput } from "@/lib/deploy/prod-env";

const GOOD: EnvInput = {
  NEXT_PUBLIC_APP_URL: "https://doorstep.app",
  NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijkl.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-value",
  SUPABASE_SERVICE_ROLE_KEY: "service-key-value",
  GROQ_API_KEY: "gsk_value",
  GROQ_MODEL: "openai/gpt-oss-120b",
  STRIPE_SECRET_KEY: "sk_live_value",
  STRIPE_WEBHOOK_SECRET: "whsec_value",
  STRIPE_PRICE_PRO_INR_MONTH: "price_pro_inr_month",
  STRIPE_PRICE_PRO_INR_QUARTER: "price_pro_inr_quarter",
  STRIPE_PRICE_PRO_USD_MONTH: "price_pro_usd_month",
  STRIPE_PRICE_PRO_USD_QUARTER: "price_pro_usd_quarter",
  STRIPE_PRICE_MAX_INR_MONTH: "price_max_inr_month",
  STRIPE_PRICE_MAX_INR_QUARTER: "price_max_inr_quarter",
  STRIPE_PRICE_MAX_USD_MONTH: "price_max_usd_month",
  STRIPE_PRICE_MAX_USD_QUARTER: "price_max_usd_quarter",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_value",
  GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "google-secret",
  GOOGLE_GMAIL_REDIRECT_URI: "https://doorstep.app/api/gmail/callback",
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  EMAIL_FINDER_PROVIDER: "hunter",
  HUNTER_API_KEY: "hunter-key",
  JOB_SOURCES_ENABLED: "greenhouse,lever",
  SCRAPER_SOURCES_ENABLED: "",
  LINKEDIN_PROFILE_FETCH: "disabled",
  SENTRY_DSN: "https://key@o1.ingest.sentry.io/1",
  NEXT_PUBLIC_SENTRY_DSN: "https://key@o1.ingest.sentry.io/1",
  SENTRY_ENVIRONMENT: "production",
  NEXT_PUBLIC_SENTRY_ENVIRONMENT: "production",
};

function names(env: EnvInput, level: "error" | "warn" = "error"): string[] {
  return checkProductionEnv(env)
    .filter((f) => f.level === level)
    .map((f) => f.name);
}

describe("checkProductionEnv", () => {
  it("passes a complete production env", () => {
    expect(checkProductionEnv(GOOD)).toEqual([]);
    expect(formatEnvReport([])).toContain("OK");
  });

  it("flags every missing required variable", () => {
    const errors = names({});
    for (const name of [
      "NEXT_PUBLIC_APP_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
      "GROQ_MODEL",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "GOOGLE_CLIENT_ID",
      "TOKEN_ENCRYPTION_KEY",
      "EMAIL_FINDER_PROVIDER",
      "JOB_SOURCES_ENABLED",
      "SENTRY_DSN",
      "NEXT_PUBLIC_SENTRY_DSN",
    ]) {
      expect(errors).toContain(name);
    }
  });

  it("rejects local, http and path app URLs", () => {
    expect(names({ ...GOOD, NEXT_PUBLIC_APP_URL: "http://doorstep.app" })).toContain("NEXT_PUBLIC_APP_URL");
    expect(names({ ...GOOD, NEXT_PUBLIC_APP_URL: "https://localhost:3000" })).toContain(
      "NEXT_PUBLIC_APP_URL",
    );
    expect(names({ ...GOOD, NEXT_PUBLIC_APP_URL: "https://doorstep.app/app" })).toContain(
      "NEXT_PUBLIC_APP_URL",
    );
  });

  it("requires Stripe live mode", () => {
    expect(names({ ...GOOD, STRIPE_SECRET_KEY: "sk_test_value" })).toContain("STRIPE_SECRET_KEY");
    expect(names({ ...GOOD, STRIPE_SECRET_KEY: "rk_live_value" })).not.toContain("STRIPE_SECRET_KEY");
    expect(names({ ...GOOD, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_value" }, "warn")).toContain(
      "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
    );
  });

  it("requires the Gmail redirect to match the app URL", () => {
    expect(
      names({ ...GOOD, GOOGLE_GMAIL_REDIRECT_URI: "http://localhost:3000/api/gmail/callback" }),
    ).toContain("GOOGLE_GMAIL_REDIRECT_URI");
  });

  it("requires a 32-byte token key", () => {
    expect(names({ ...GOOD, TOKEN_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") })).toContain(
      "TOKEN_ENCRYPTION_KEY",
    );
    expect(names({ ...GOOD, TOKEN_ENCRYPTION_KEY: "not base64!" })).toContain("TOKEN_ENCRYPTION_KEY");
  });

  it("rejects mock providers and sources", () => {
    expect(names({ ...GOOD, EMAIL_FINDER_PROVIDER: "mock" })).toContain("EMAIL_FINDER_PROVIDER");
    expect(names({ ...GOOD, EMAIL_FINDER_PROVIDER: "none" }, "warn")).toContain("EMAIL_FINDER_PROVIDER");
    expect(names({ ...GOOD, HUNTER_API_KEY: "" })).toContain("HUNTER_API_KEY");
    expect(names({ ...GOOD, EMAIL_FINDER_PROVIDER: "clearbit" })).toContain("EMAIL_FINDER_PROVIDER");
    expect(names({ ...GOOD, JOB_SOURCES_ENABLED: "greenhouse,mock" })).toContain("JOB_SOURCES_ENABLED");
  });

  it("warns about the Adzuna licence and needs its keys", () => {
    const env = { ...GOOD, JOB_SOURCES_ENABLED: "greenhouse,adzuna" };
    expect(names(env, "warn")).toContain("JOB_SOURCES_ENABLED");
    expect(names(env)).toContain("ADZUNA_APP_KEY");
  });

  it("keeps gated scraping off", () => {
    expect(names({ ...GOOD, SCRAPER_SOURCES_ENABLED: "linkedin" })).toContain("SCRAPER_SOURCES_ENABLED");
    expect(names({ ...GOOD, LINKEDIN_PROFILE_FETCH: "worker" })).toContain("LINKEDIN_PROFILE_FETCH");
  });

  it("flags a service key equal to the anon key", () => {
    expect(names({ ...GOOD, SUPABASE_SERVICE_ROLE_KEY: "anon-key-value" })).toContain(
      "SUPABASE_SERVICE_ROLE_KEY",
    );
  });

  it("never puts values in findings or the report", () => {
    const env: EnvInput = {
      ...GOOD,
      STRIPE_SECRET_KEY: "sk_test_SECRETVALUE",
      TOKEN_ENCRYPTION_KEY: "SECRETSHORT=",
    };
    const findings = checkProductionEnv(env);
    const text = JSON.stringify(findings) + formatEnvReport(findings);
    expect(text).not.toContain("SECRETVALUE");
    expect(text).not.toContain("SECRETSHORT");
    expect(formatEnvReport(findings)).toMatch(/2 error\(s\)/);
  });
});
