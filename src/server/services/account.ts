import "server-only";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/config/env";
import { ACCOUNT } from "@/config/constants";
import { buildExport, EXPORT_TABLES, filePathsOf, type UserExport } from "@/lib/account/export";
import { deleteAccount, type DeletionResult } from "@/lib/account/deletion";
import { getStripe, isStripeKeySet } from "@/lib/billing/stripe";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { revokeGmailForDeletion } from "./gmail";

/** Settings: account, export and deletion (task T26, appflow.md 13, DATABASE.md section 8). */

const BUCKET = "documents";

export interface AccountInfo {
  /** The user can sign in with a password (an email identity), so changing it makes sense. */
  hasPassword: boolean;
  providers: string[];
  /** A paid subscription that deletion would cancel (active, trialing or past due). */
  hasSubscription: boolean;
}

export async function getAccountInfo(): Promise<AccountInfo> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const providers = ((user?.app_metadata as { providers?: string[] } | undefined)?.providers ?? []).filter(
    (p): p is string => typeof p === "string",
  );
  const identities = user?.identities?.map((i) => i.provider) ?? [];
  const all = [...new Set([...providers, ...identities])];
  const { data: sub } = await supabase.from("subscriptions").select("status").maybeSingle();
  const status = (sub as { status?: string } | null)?.status;
  return {
    hasPassword: all.includes("email"),
    providers: all,
    hasSubscription: status === "active" || status === "trialing" || status === "past_due",
  };
}

/** Name is kept in the profile and in the auth metadata the app shell reads. */
export async function updateName(userId: string, fullName: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ full_name: fullName }).eq("id", userId);
  if (error) {
    logger.error("account.name_update_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your name could not be saved. Try again.");
  }
  const { error: authError } = await supabase.auth.updateUser({ data: { full_name: fullName } });
  if (authError) logger.warn("account.name_metadata_failed", { code: authError.code });
}

export type PasswordProblem = { message: string; fieldErrors?: Record<string, string[]> };

/**
 * Checks the current password with a separate client that keeps no session, then sets the new one on the
 * user's own session. Supabase rejects a weak or reused password. Returns null on success.
 */
export async function changePassword(
  email: string,
  currentPassword: string,
  password: string,
): Promise<PasswordProblem | null> {
  const env = getPublicEnv();
  const checker = createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: checkError } = await checker.auth.signInWithPassword({ email, password: currentPassword });
  if (checkError) {
    return {
      message: "Your current password is not correct.",
      fieldErrors: { currentPassword: ["Your current password is not correct."] },
    };
  }
  await checker.auth.signOut({ scope: "local" }).catch(() => undefined);

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (!error) return null;
  logger.warn("account.password_update_failed", { status: error.status, code: error.code });
  if (error.code === "same_password") {
    return {
      message: "Choose a password you have not used for this account before.",
      fieldErrors: { password: ["Choose a different password."] },
    };
  }
  if (error.code === "weak_password") {
    return {
      message: "Choose a stronger password.",
      fieldErrors: { password: ["Choose a stronger password."] },
    };
  }
  if (error.code === "reauthentication_needed") {
    return { message: "Log out and log in again, then change your password." };
  }
  throw new AppError("INTERNAL", "We could not update your password. Try again.");
}

async function readAll(
  supabase: SupabaseClient,
  spec: (typeof EXPORT_TABLES)[number],
  userId: string,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < ACCOUNT.exportMaxRowsPerTable; from += ACCOUNT.exportPageSize) {
    let query = supabase.from(spec.table).select(spec.select).eq(spec.owner, userId);
    for (const column of spec.order) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(from, from + ACCOUNT.exportPageSize - 1);
    if (error) {
      logger.error("account.export_read_failed", { table: spec.table, code: error.code });
      throw new AppError("INTERNAL", "Your export could not be built. Try again in a moment.");
    }
    const page = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < ACCOUNT.exportPageSize) break;
  }
  return rows;
}

/** Everything the user owns, read under their own session so RLS limits it to their rows. */
export async function buildUserExport(userId: string, now = new Date()): Promise<UserExport> {
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const data: Record<string, unknown> = {};
  for (const spec of EXPORT_TABLES) {
    const rows = await readAll(supabase, spec, userId);
    data[spec.key] = spec.single ? (rows[0] ?? null) : rows;
  }

  const paths = filePathsOf(data, userId);
  let urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed, error } = await createAdminClient()
      .storage.from(BUCKET)
      .createSignedUrls([...new Set(paths.map((p) => p.path))], ACCOUNT.exportLinkSeconds);
    if (error) logger.warn("account.export_links_failed");
    urls = new Map(
      (signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])),
    );
  }
  return buildExport(
    data,
    paths.map((p) => ({ ...p, url: urls.get(p.path) ?? null })),
    now,
    ACCOUNT.exportLinkSeconds / 3600,
  );
}

/** Every object under `{userId}/` in the documents bucket. Storage lists one folder level at a time. */
async function listUserObjects(admin: SupabaseClient, userId: string): Promise<string[]> {
  const files: string[] = [];
  const folders = [userId];
  while (folders.length > 0) {
    const folder = folders.pop() as string;
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(BUCKET).list(folder, { limit: 1000, offset });
      if (error) throw new Error(`list_failed:${error.name}`);
      for (const entry of data ?? []) {
        const path = `${folder}/${entry.name}`;
        if (entry.id === null) folders.push(path);
        else files.push(path);
      }
      if ((data ?? []).length < 1000) break;
    }
  }
  return files;
}

async function removeUserFiles(admin: SupabaseClient, userId: string): Promise<number> {
  const files = await listUserObjects(admin, userId);
  for (let i = 0; i < files.length; i += ACCOUNT.storageBatch) {
    const { error } = await admin.storage.from(BUCKET).remove(files.slice(i, i + ACCOUNT.storageBatch));
    if (error) throw new Error(`remove_failed:${error.name}`);
  }
  return files.length;
}

/** Cancels any subscription now, without a refund, by deleting the Stripe customer (D-050). */
async function cancelStripe(admin: SupabaseClient, userId: string): Promise<{ hadCustomer: boolean }> {
  const { data, error } = await admin
    .from("subscriptions")
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`subscription_read_failed:${error.code}`);
  const customerId = (data as { stripe_customer_id?: string } | null)?.stripe_customer_id;
  if (!customerId) return { hadCustomer: false };
  if (!isStripeKeySet()) throw new Error("stripe_not_configured");
  try {
    await getStripe().customers.del(customerId);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "resource_missing") throw e;
  }
  return { hadCustomer: true };
}

export async function deleteUserAccount(userId: string): Promise<DeletionResult> {
  const admin = createAdminClient();
  const result = await deleteAccount({
    cancelBilling: () => cancelStripe(admin, userId),
    removeFiles: () => removeUserFiles(admin, userId),
    revokeGmail: () => revokeGmailForDeletion(userId),
    deleteUser: async () => {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw new Error(`delete_user_failed:${error.status ?? ""}`);
    },
    recordAudit: async (meta) => {
      // No user id, email or name: the record only says that an account was deleted and how.
      const { error } = await admin.from("audit_log").insert({
        actor_id: null,
        action: "account_deleted",
        entity_type: "user",
        entity_id: "redacted",
        meta,
      });
      if (error) logger.error("account.audit_failed", { code: error.code });
      // Earlier audit rows keep what happened but no longer point to the person.
      await admin.from("audit_log").update({ actor_id: null }).eq("actor_id", userId);
    },
  });
  if (result.ok) logger.info("account.deleted", { ...result.meta });
  else logger.error("account.delete_failed", { step: result.step });
  return result;
}
