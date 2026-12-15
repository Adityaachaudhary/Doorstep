import "server-only";
import { randomUUID } from "node:crypto";
import { FILE_LIMITS } from "@/config/constants";
import {
  parseUploadPath,
  planUpload,
  uploadFolder,
  type UploadKind,
  type UploadPath,
  type UploadRequest,
} from "@/lib/documents/upload";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

/**
 * Direct uploads (D-056). Everything runs under the user's own session, so the Storage policies of
 * migration 0003 apply: a user can only write to, read and delete their own resume/ and linkedin/ folders.
 */

const BUCKET = "documents";
/** Upload folders kept in one listing; a user normally has one or two. */
const SWEEP_LIMIT = 100;

export interface UploadTicket {
  path: string;
  token: string;
  contentType: string;
}

export interface UploadMessages {
  empty: string;
  tooLarge: string;
  wrongType: string;
}

export const UPLOAD_NOT_FOUND = "The upload did not finish. Choose the file and try again.";

/** Plans the path and asks Storage for a one-time signed upload token for it. */
export async function createUploadTicket(
  kind: UploadKind,
  userId: string,
  request: UploadRequest,
  messages: UploadMessages,
): Promise<UploadTicket> {
  const plan = planUpload(kind, userId, request, randomUUID());
  if (!plan.ok) throw new AppError("VALIDATION", messages[plan.error]);
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(plan.upload.path);
  if (error || !data?.token) {
    logger.error("uploads.ticket_failed", { kind, reason: error?.name });
    throw new AppError("INTERNAL", "The upload could not start. Try again in a moment.");
  }
  return { path: plan.upload.path, token: data.token, contentType: plan.upload.contentType };
}

export interface StoredUpload extends UploadPath {
  path: string;
  bytes: Uint8Array;
}

/**
 * Reads back a finished upload. The path must be one this code could have planned for this user. Size is
 * checked again on the real bytes; the caller checks the content type. A file that fails a check is removed.
 */
export async function readUpload(
  kind: UploadKind,
  userId: string,
  path: string,
  messages: UploadMessages,
): Promise<StoredUpload> {
  const parsed = parseUploadPath(kind, userId, path);
  if (!parsed) throw new AppError("NOT_FOUND", UPLOAD_NOT_FOUND);
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) {
    logger.warn("uploads.download_failed", { kind, reason: error?.name });
    throw new AppError("NOT_FOUND", UPLOAD_NOT_FOUND);
  }
  const bytes = new Uint8Array(await data.arrayBuffer());
  const sizeError =
    bytes.length === 0
      ? messages.empty
      : bytes.length > FILE_LIMITS.maxUploadBytes
        ? messages.tooLarge
        : null;
  if (sizeError) {
    await removeUpload(kind, path);
    throw new AppError("VALIDATION", sizeError);
  }
  return { ...parsed, path, bytes };
}

/** Best effort: a file left behind is swept on the next upload or removed with the account. */
export async function removeUpload(kind: UploadKind, path: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) logger.warn("uploads.remove_failed", { kind, reason: error.name });
}

/**
 * Removes upload folders of this kind that are not in `keep` (uploads whose finish step never ran, for
 * example a closed tab). Best effort; never throws.
 */
export async function sweepUploads(kind: UploadKind, userId: string, keep: Set<string>): Promise<void> {
  try {
    const supabase = await createClient();
    const root = uploadFolder(kind, userId);
    const { data: folders, error } = await supabase.storage.from(BUCKET).list(root, { limit: SWEEP_LIMIT });
    if (error) throw error;
    const stale: string[] = [];
    for (const folder of folders ?? []) {
      if (folder.id !== null || keep.has(folder.name)) continue;
      const { data: files, error: listError } = await supabase.storage
        .from(BUCKET)
        .list(`${root}/${folder.name}`, { limit: SWEEP_LIMIT });
      if (listError) throw listError;
      for (const file of files ?? []) stale.push(`${root}/${folder.name}/${file.name}`);
    }
    if (stale.length === 0) return;
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(stale);
    if (removeError) throw removeError;
    logger.info("uploads.swept", { kind, files: stale.length });
  } catch (error) {
    logger.warn("uploads.sweep_failed", { kind, reason: (error as Error)?.name });
  }
}
