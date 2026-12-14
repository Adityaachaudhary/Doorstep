/**
 * Account deletion steps (task T26, appflow.md 13, DATABASE.md section 8, D-050). Pure: the service passes
 * the real Stripe, Storage, Gmail and Auth calls in; tests pass fakes.
 *
 * Order matters. Stripe goes first: if the subscription cannot be cancelled, nothing is deleted, so the
 * user is never charged after leaving. Files go next, while the user still exists, so a failure can be
 * retried. Gmail revocation is best effort (the stored token is deleted with the account either way).
 * Deleting the auth user then cascades every user-owned row. The audit record holds no personal data.
 */

export type DeletionStep = "billing" | "files" | "gmail" | "user" | "audit";

export interface DeletionDeps {
  /** Cancels any subscription now (no refund) and deletes the Stripe customer. Throws on failure. */
  cancelBilling(): Promise<{ hadCustomer: boolean }>;
  /** Removes every stored file under the user's folder. Returns how many. Throws on failure. */
  removeFiles(): Promise<number>;
  /** Revokes the Gmail token at Google. Never throws; false when there was nothing to revoke or it failed. */
  revokeGmail(): Promise<{ hadConnection: boolean; revoked: boolean }>;
  /** Deletes the auth user; rows cascade. Throws on failure. */
  deleteUser(): Promise<void>;
  /** Writes the minimal audit record. Failures are reported, not thrown. */
  recordAudit(meta: DeletionAuditMeta): Promise<void>;
}

export interface DeletionAuditMeta {
  had_subscription: boolean;
  had_gmail: boolean;
  gmail_revoked: boolean;
  files_removed: number;
}

export type DeletionResult = { ok: true; meta: DeletionAuditMeta } | { ok: false; step: DeletionStep };

export async function deleteAccount(deps: DeletionDeps): Promise<DeletionResult> {
  let billing: { hadCustomer: boolean };
  try {
    billing = await deps.cancelBilling();
  } catch {
    return { ok: false, step: "billing" };
  }

  let filesRemoved: number;
  try {
    filesRemoved = await deps.removeFiles();
  } catch {
    return { ok: false, step: "files" };
  }

  const gmail = await deps.revokeGmail();

  try {
    await deps.deleteUser();
  } catch {
    return { ok: false, step: "user" };
  }

  const meta: DeletionAuditMeta = {
    had_subscription: billing.hadCustomer,
    had_gmail: gmail.hadConnection,
    gmail_revoked: gmail.revoked,
    files_removed: filesRemoved,
  };
  try {
    await deps.recordAudit(meta);
  } catch {
    // The account is gone; a missing audit row must not tell the user it failed.
  }
  return { ok: true, meta };
}

export const DELETION_FAILURE_MESSAGES: Record<DeletionStep, string> = {
  billing:
    "Your subscription could not be cancelled at Stripe, so nothing was deleted. Try again in a few minutes.",
  files:
    "Some of your files could not be removed, so your account was not deleted. Try again in a few minutes.",
  gmail: "Your account could not be deleted. Try again in a few minutes.",
  user: "Your files were removed but your account could not be deleted. Try again in a few minutes.",
  audit: "Your account could not be deleted. Try again in a few minutes.",
};
