import { RESUMES } from "@/config/constants";
import { detectResumeType, displayFileName, RESUME_MIME } from "@/lib/documents/file-type";
import type { UploadRequest } from "@/lib/documents/upload";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import { createUploadTicket, readUpload, removeUpload, sweepUploads, type UploadTicket } from "./uploads";

const BUCKET = "documents";
const COLUMNS = "id,user_id,file_path,original_filename,mime_type,is_primary,created_at";

export const RESUME_MESSAGES = {
  wrongType: "This file type is not supported. Upload a PDF or DOCX file.",
  tooLarge: "This file is larger than 5 MB. Upload a smaller file.",
  empty: "This file is empty. Choose your resume file and try again.",
} as const;

export interface ResumeSummary {
  id: string;
  fileName: string;
  fileType: "PDF" | "DOCX";
  uploadedAt: string;
}

interface ResumeRow {
  id: string;
  user_id: string;
  file_path: string;
  original_filename: string;
  mime_type: string;
  is_primary: boolean;
  created_at: string;
}

/** Every stored resume lives under the owner's own folder; anything else is refused before Storage is asked. */
export function resumeFolder(userId: string): string {
  return `${userId}/resume/`;
}

function toSummary(row: ResumeRow): ResumeSummary {
  return {
    id: row.id,
    fileName: row.original_filename,
    fileType: row.mime_type === RESUME_MIME.pdf ? "PDF" : "DOCX",
    uploadedAt: row.created_at,
  };
}

async function listRows(userId: string): Promise<ResumeRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(RESUMES.listLimit);
  if (error) {
    logger.error("resumes.list_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your resume could not be loaded.");
  }
  return (data ?? []) as ResumeRow[];
}

/**
 * The user's resume, newest first. V1 keeps one resume (D-031); more than one appears only if removing an
 * old one failed, and then the user still sees it and can delete it.
 */
export async function listResumes(userId: string): Promise<ResumeSummary[]> {
  return (await listRows(userId)).map(toSummary);
}

async function getOwnResume(userId: string, resumeId: string): Promise<ResumeRow> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select(COLUMNS)
    .eq("id", resumeId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("resumes.get_failed", { code: error.code });
    throw new AppError("INTERNAL", "This resume could not be loaded. Try again in a moment.");
  }
  const row = data as ResumeRow | null;
  // A row whose path points outside the owner's folder was not written by this code; treat it as missing.
  if (!row || !row.file_path.startsWith(resumeFolder(userId))) {
    throw new AppError("NOT_FOUND", "This resume no longer exists.");
  }
  return row;
}

/** Removes the file first, then the row, so a failure never leaves a stored resume the user cannot see. */
async function removeResume(userId: string, row: ResumeRow): Promise<void> {
  const supabase = await createClient();
  const { error: storageError } = await supabase.storage.from(BUCKET).remove([row.file_path]);
  if (storageError) {
    logger.error("resumes.storage_delete_failed", { docId: row.id, reason: storageError.name });
    throw new AppError("INTERNAL", "Your resume was not deleted. Try again in a moment.");
  }
  const { error } = await supabase.from("resumes").delete().eq("id", row.id).eq("user_id", userId);
  if (error) {
    logger.error("resumes.delete_failed", { docId: row.id, code: error.code });
    throw new AppError("INTERNAL", "Your resume was not deleted. Try again in a moment.");
  }
}

/** Step 1 of a direct upload (D-056): checks the declared name and size and returns a signed upload token. */
export async function createResumeUploadTicket(
  userId: string,
  request: UploadRequest,
): Promise<UploadTicket> {
  return createUploadTicket("resume", userId, request, RESUME_MESSAGES);
}

/**
 * Step 2, after the browser has put the file in Storage: checks the stored bytes by content, records the
 * resume, then replaces the old one (V1 keeps one, D-031). The old one is removed only after the new one is
 * recorded, so a rejected or failed upload never costs the user their current resume.
 */
export async function completeResumeUpload(
  userId: string,
  path: string,
  originalName: string,
): Promise<ResumeSummary> {
  const upload = await readUpload("resume", userId, path, RESUME_MESSAGES);
  const type = detectResumeType(upload.bytes);
  // The stored name carries the extension the user chose; the content must match it.
  if (!type || type !== upload.extension) {
    await removeUpload("resume", path);
    throw new AppError("VALIDATION", RESUME_MESSAGES.wrongType);
  }

  const previous = await listRows(userId);
  if (previous.some((row) => row.file_path === path)) {
    throw new AppError("CONFLICT", "This resume is already uploaded.");
  }
  const supabase = await createClient();
  const id = upload.uploadId;

  // Not primary yet: the partial unique index allows one primary per user, and the old one still holds it.
  const { data, error: insertError } = await supabase
    .from("resumes")
    .insert({
      id,
      user_id: userId,
      file_path: path,
      original_filename: displayFileName(originalName),
      mime_type: RESUME_MIME[type],
      is_primary: false,
    })
    .select(COLUMNS)
    .single();
  if (insertError?.code === "23505") {
    // A second finish for the same upload (double submit): the first one recorded it; keep its file.
    throw new AppError("CONFLICT", "This resume is already uploaded.");
  }
  if (insertError || !data) {
    logger.error("resumes.insert_failed", { code: insertError?.code });
    // Do not leave an unlisted copy of the user's resume behind.
    await removeUpload("resume", path);
    throw new AppError("INTERNAL", "Your resume was not uploaded. Try again in a moment.");
  }

  let replacedAll = true;
  for (const old of previous) {
    try {
      await removeResume(userId, old);
    } catch {
      // The new resume is saved; the old one stays listed so the user can delete it themselves.
      replacedAll = false;
    }
  }

  if (replacedAll) {
    const { error: primaryError } = await supabase
      .from("resumes")
      .update({ is_primary: true })
      .eq("id", id)
      .eq("user_id", userId);
    if (primaryError) logger.error("resumes.primary_set_failed", { docId: id, code: primaryError.code });
  } else {
    logger.warn("resumes.replace_incomplete", { docId: id });
  }

  // Uploads whose finish step never ran (a closed tab) are removed; listed resumes are kept.
  const kept = new Set([id, ...(await listRows(userId)).map((row) => row.file_path.split("/")[2] ?? "")]);
  await sweepUploads("resume", userId, kept);

  logger.info("resumes.uploaded", { docId: id, type, bytes: upload.bytes.length, replaced: previous.length });
  return toSummary(data as ResumeRow);
}

/** Deletes the user's resume (file first, then row). */
export async function deleteResume(userId: string, resumeId: string): Promise<void> {
  const row = await getOwnResume(userId, resumeId);
  await removeResume(userId, row);
  logger.info("resumes.deleted", { docId: resumeId });
}

/** A short-lived link that downloads the file under its original name. */
export async function createResumeDownloadUrl(userId: string, resumeId: string): Promise<string> {
  const row = await getOwnResume(userId, resumeId);
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(row.file_path, RESUMES.signedUrlSeconds, { download: row.original_filename });
  if (error || !data?.signedUrl) {
    logger.error("resumes.signed_url_failed", { reason: error?.name });
    throw new AppError("INTERNAL", "The download link could not be created. Try again in a moment.");
  }
  return data.signedUrl;
}
