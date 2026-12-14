import "server-only";
import { requireEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { decryptToken, encryptToken } from "@/lib/gmail/crypto";
import { revokeToken } from "@/lib/gmail/oauth";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Gmail connection storage (task T20, Architecture 5.10). The refresh token is encrypted with AES-256-GCM
 * before it is stored and is written and read only with the service role; client roles cannot select the
 * token column (migration 0007). Nothing here logs a token or an address.
 */

export interface GmailConnection {
  googleEmail: string;
  scopes: string[];
  connectedAt: string;
  revokedAt: string | null;
}

/** The signed-in user's connection, without the token. */
export async function getGmailConnection(userId: string): Promise<GmailConnection | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("gmail_connections")
    .select("google_email,scopes,connected_at,revoked_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("gmail.read_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your Gmail connection could not be loaded. Try again in a moment.");
  }
  const row = data as {
    google_email: string;
    scopes: string[] | null;
    connected_at: string;
    revoked_at: string | null;
  } | null;
  return row
    ? {
        googleEmail: row.google_email,
        scopes: row.scopes ?? [],
        connectedAt: row.connected_at,
        revokedAt: row.revoked_at,
      }
    : null;
}

async function storedRefreshToken(userId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("gmail_connections")
    .select("refresh_token_encrypted")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("gmail.token_read_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your Gmail connection could not be loaded. Try again in a moment.");
  }
  const encrypted = (data as { refresh_token_encrypted?: string } | null)?.refresh_token_encrypted;
  if (!encrypted) return null;
  try {
    return await decryptToken(encrypted, requireEnv("TOKEN_ENCRYPTION_KEY"));
  } catch {
    // A token encrypted with an older key cannot be revoked by us; the row is still removed.
    logger.warn("gmail.token_unreadable");
    return null;
  }
}

/**
 * Stores a new connection (replacing an older one). The older refresh token, if any, is revoked at Google
 * after the new one is saved, so a reconnect never leaves a second live token behind.
 */
export async function saveGmailConnection(
  userId: string,
  input: { googleEmail: string; refreshToken: string; scopes: string[] },
): Promise<void> {
  const previous = await storedRefreshToken(userId).catch(() => null);
  const encrypted = await encryptToken(input.refreshToken, requireEnv("TOKEN_ENCRYPTION_KEY"));
  const { error } = await createAdminClient().from("gmail_connections").upsert(
    {
      user_id: userId,
      google_email: input.googleEmail,
      refresh_token_encrypted: encrypted,
      scopes: input.scopes,
      connected_at: new Date().toISOString(),
      revoked_at: null,
    },
    { onConflict: "user_id" },
  );
  if (error) {
    logger.error("gmail.save_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your Gmail connection could not be saved. Try again in a moment.");
  }
  if (previous && previous !== input.refreshToken) {
    const outcome = await revokeToken(previous);
    if (outcome === "failed") logger.warn("gmail.previous_revoke_failed");
  }
  logger.info("gmail.connected", { scopes: input.scopes.length });
}

/**
 * Account deletion (T26): revokes the token at Google without deleting the row (the cascade does that).
 * Never throws: a missing key, an unreadable token or Google being down only gives revoked: false.
 */
export async function revokeGmailForDeletion(
  userId: string,
): Promise<{ hadConnection: boolean; revoked: boolean }> {
  try {
    const { data } = await createAdminClient()
      .from("gmail_connections")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (!data) return { hadConnection: false, revoked: false };
    const token = await storedRefreshToken(userId);
    const revoked = token ? (await revokeToken(token)) === "revoked" : false;
    return { hadConnection: true, revoked };
  } catch {
    logger.warn("gmail.deletion_revoke_failed");
    return { hadConnection: true, revoked: false };
  }
}

/**
 * Disconnects Gmail: revokes the token at Google, then deletes the row. The row is deleted even when
 * Google cannot be reached, and the caller tells the user to remove access in their Google account.
 */
export async function disconnectGmail(userId: string): Promise<{ revokedAtGoogle: boolean }> {
  const token = await storedRefreshToken(userId);
  const outcome = token ? await revokeToken(token) : "failed";
  const { error } = await createAdminClient().from("gmail_connections").delete().eq("user_id", userId);
  if (error) {
    logger.error("gmail.delete_failed", { code: error.code });
    throw new AppError("INTERNAL", "Gmail could not be disconnected. Try again in a moment.");
  }
  logger.info("gmail.disconnected", { revokedAtGoogle: outcome === "revoked" });
  return { revokedAtGoogle: outcome === "revoked" };
}
