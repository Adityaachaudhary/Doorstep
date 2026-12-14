"use server";

import { ACCOUNT } from "@/config/constants";
import { isSupabaseConfigured } from "@/config/env";
import { DELETION_FAILURE_MESSAGES } from "@/lib/account/deletion";
import { fail, ok, toFailure, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { changePasswordSchema, isDeleteConfirmation, nameSchema } from "@/lib/validation/account";
import { changePassword, deleteUserAccount, getAccountInfo, updateName } from "@/server/services/account";
import { getCurrentUser } from "@/server/services/auth";

/** Settings actions (task T26). */

function fieldErrorsOf(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

async function signedInUser() {
  if (!isSupabaseConfigured()) return null;
  return getCurrentUser();
}

export async function updateNameAction(input: unknown): Promise<ActionResult<{ fullName: string }>> {
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Check your name.", fieldErrorsOf(parsed.error.issues));
  }
  try {
    const user = await signedInUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    if (!rateLimit(`account-name:${user.id}`, 10, 60_000).allowed) {
      return fail("RATE_LIMITED", "Too many changes. Try again in a minute.");
    }
    await updateName(user.id, parsed.data.fullName);
    return ok({ fullName: parsed.data.fullName });
  } catch (error) {
    return toFailure(error, (e) => logger.error("account.name_error", { e: e as Error }));
  }
}

export async function changePasswordAction(input: unknown): Promise<ActionResult<{ changed: true }>> {
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Check the highlighted fields.", fieldErrorsOf(parsed.error.issues));
  }
  try {
    const user = await signedInUser();
    if (!user?.email) return fail("UNAUTHENTICATED", "Sign in to continue.");
    if (!(await getAccountInfo()).hasPassword) {
      return fail("FORBIDDEN", "You sign in with Google, so there is no Doorstep password to change.");
    }
    if (!rateLimit(`account-password:${user.id}`, ACCOUNT.passwordChangesPerMinute, 60_000).allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
    }
    const problem = await changePassword(user.email, parsed.data.currentPassword, parsed.data.password);
    if (problem) return fail("VALIDATION", problem.message, problem.fieldErrors);
    return ok({ changed: true });
  } catch (error) {
    return toFailure(error, (e) => logger.error("account.password_error", { e: e as Error }));
  }
}

export async function deleteAccountAction(
  confirmation: unknown,
): Promise<ActionResult<{ redirectTo: string }>> {
  if (!isDeleteConfirmation(confirmation)) {
    return fail("VALIDATION", `Type "${ACCOUNT.deleteConfirmPhrase}" to confirm.`, {
      confirmation: [`Type "${ACCOUNT.deleteConfirmPhrase}" exactly.`],
    });
  }
  try {
    const user = await signedInUser();
    if (!user) return fail("UNAUTHENTICATED", "Sign in to continue.");
    if (!rateLimit(`account-delete:${user.id}`, ACCOUNT.deletionsPerHour, 3_600_000).allowed) {
      return fail("RATE_LIMITED", "Too many attempts. Try again later.");
    }
    const result = await deleteUserAccount(user.id);
    if (!result.ok) return fail("INTERNAL", DELETION_FAILURE_MESSAGES[result.step]);
    // The user no longer exists; clear the session cookies on this browser.
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return ok({ redirectTo: "/login?deleted=1" });
  } catch (error) {
    return toFailure(error, (e) => logger.error("account.delete_error", { e: e as Error }));
  }
}
