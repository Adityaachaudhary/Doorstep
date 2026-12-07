"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPublicEnv, isSupabaseConfigured } from "@/config/env";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { safeNextPath } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";
import { forgotSchema, loginSchema, resetPasswordSchema, signupSchema } from "@/lib/validation/auth";

const NOT_CONFIGURED = fail(
  "FEATURE_DISABLED",
  "Sign-in is not available yet because Supabase is not configured. Copy .env.example to .env.local and set the Supabase values.",
);

async function clientKey(scope: string, extra = ""): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return `${scope}:${ip}:${extra.toLowerCase()}`;
}

export async function loginAction(
  input: unknown,
  next?: string,
): Promise<ActionResult<{ redirectTo: string }>> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success)
    return fail("VALIDATION", "Check the highlighted fields.", parsed.error.flatten().fieldErrors);

  if (!rateLimit(await clientKey("login", parsed.data.email), 8, 60_000).allowed) {
    return fail("RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    logger.warn("auth.login_failed", { status: error.status });
    if (error.code === "email_not_confirmed") {
      return fail("FORBIDDEN", "Verify your email first. Check your inbox for the link we sent.");
    }
    return fail("UNAUTHENTICATED", "The email or password is not correct.");
  }
  return ok({ redirectTo: safeNextPath(next) });
}

export async function signupAction(
  input: unknown,
): Promise<ActionResult<{ needsEmailConfirmation: boolean }>> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success)
    return fail("VALIDATION", "Check the highlighted fields.", parsed.error.flatten().fieldErrors);

  if (!rateLimit(await clientKey("signup"), 5, 60_000).allowed) {
    return fail("RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${getPublicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=/onboarding`,
    },
  });
  if (error) {
    logger.warn("auth.signup_failed", { status: error.status });
    return fail(
      "VALIDATION",
      "We could not create that account. Try a different email or a stronger password.",
    );
  }
  return ok({ needsEmailConfirmation: !data.session });
}

export async function forgotPasswordAction(input: unknown): Promise<ActionResult<null>> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = forgotSchema.safeParse(input);
  if (!parsed.success)
    return fail("VALIDATION", "Enter a valid email address.", parsed.error.flatten().fieldErrors);

  if (!rateLimit(await clientKey("forgot", parsed.data.email), 3, 60_000).allowed) {
    return fail("RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
  }

  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${getPublicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=/reset-password`,
  });
  // Always succeed so the form does not reveal which emails have accounts.
  return ok(null);
}

/** Sets a new password for the signed-in user. Reached from the reset link, which signs the user in. */
export async function updatePasswordAction(input: unknown): Promise<ActionResult<{ redirectTo: string }>> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success)
    return fail("VALIDATION", "Check the highlighted fields.", parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("UNAUTHENTICATED", "This reset link has expired. Request a new one.");

  if (!rateLimit(await clientKey("reset", user.id), 5, 60_000).allowed) {
    return fail("RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    logger.warn("auth.password_update_failed", { status: error.status, code: error.code });
    if (error.code === "same_password") {
      return fail("VALIDATION", "Choose a password you have not used for this account before.", {
        password: ["Choose a different password."],
      });
    }
    if (error.code === "weak_password") {
      return fail("VALIDATION", "Choose a stronger password.", { password: ["Choose a stronger password."] });
    }
    return fail("INTERNAL", "We could not update your password. Try again.");
  }
  return ok({ redirectTo: "/dashboard" });
}

/** Starts Google sign-in. `next` is where the user lands afterwards (same-site paths only). */
export async function googleSignInAction(next?: string): Promise<ActionResult<{ url: string }>> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  if (!rateLimit(await clientKey("google"), 10, 60_000).allowed) {
    return fail("RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
  }
  const target = safeNextPath(next);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${getPublicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=${encodeURIComponent(target)}`,
    },
  });
  if (error || !data.url) {
    logger.warn("auth.google_failed", { status: error?.status });
    return fail("PROVIDER_FAILED", "Google sign-in is not available right now.");
  }
  return ok({ url: data.url });
}

export async function logoutAction(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
