// Settings for the signed-in end-to-end flows (task T31). They never run against the production project:
// they create and delete users and rows, and the outreach flow runs the send step with a fake sender.

/** The hosted Doorstep project. Signed-in flows refuse to run against it. */
export const PRODUCTION_PROJECT_REFS = ["yqndnwjfudlndsycsmrz"];

export interface E2EProject {
  supabaseUrl: string;
  serviceRoleKey: string;
  /** The app under test talks to the same test project and has a Groq key: drafting and preparing run. */
  ai: boolean;
  /** STRIPE_SECRET_KEY on the app under test is a test-mode key (sk_test_...). */
  stripeTestMode: boolean;
}

export type E2EProjectResult = { ok: true; project: E2EProject } | { ok: false; reason: string };

/** Reads the E2E_* variables. Returns why the signed-in flows are skipped when they are not set or unsafe. */
export function readE2EProject(env: Record<string, string | undefined> = process.env): E2EProjectResult {
  if (env.E2E_SIGNED_IN !== "1") {
    return {
      ok: false,
      reason: "Set E2E_SIGNED_IN=1 and the E2E_* test-project variables to run signed-in flows.",
    };
  }
  const supabaseUrl = env.E2E_SUPABASE_URL?.trim();
  const serviceRoleKey = env.E2E_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return { ok: false, reason: "E2E_SUPABASE_URL and E2E_SUPABASE_SERVICE_ROLE_KEY are required." };
  }
  if (!env.E2E_BASE_URL?.trim()) {
    return {
      ok: false,
      reason: "E2E_BASE_URL is required: an app started against the same test project.",
    };
  }
  if (isProductionProject(supabaseUrl)) {
    return { ok: false, reason: "E2E_SUPABASE_URL is the production project. Use a separate test project." };
  }
  return {
    ok: true,
    project: {
      supabaseUrl,
      serviceRoleKey,
      ai: env.E2E_AI === "1",
      stripeTestMode: env.E2E_STRIPE_TEST === "1",
    },
  };
}

export function isProductionProject(supabaseUrl: string): boolean {
  let host: string;
  try {
    host = new URL(supabaseUrl).hostname.toLowerCase();
  } catch {
    // An unreadable URL is never trusted as a test project.
    return true;
  }
  return PRODUCTION_PROJECT_REFS.some((ref) => host === `${ref}.supabase.co` || host.startsWith(`${ref}.`));
}
