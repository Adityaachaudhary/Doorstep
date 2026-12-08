import { randomUUID } from "node:crypto";
import { FILE_LIMITS, RESUMES } from "@/config/constants";
import {
  detectResumeType,
  displayFileName,
  RESUME_MIME,
  safeResumeFileName,
} from "@/lib/documents/file-type";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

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
    logger.error("resumes.storage_delete_failed", { resumeId: row.id, reason: storageError.message });
    throw new AppError("INTERNAL", "Your resume was not deleted. Try again in a moment.");
  }
  const { error } = await supabase.from("resumes").delete().eq("id", row.id).eq("user_id", userId);
  if (error) {
    logger.error("resumes.delete_failed", { resumeId: row.id, code: error.code });
    throw new AppError("INTERNAL", "Your resume was not deleted. Try again in a moment.");
  }
}

/**
 * Checks size and content, stores the new file, then replaces the old resume (V1 keeps one, D-031).
 * The old one is removed only after the new one is safely stored and recorded, so a rejected or failed
 * upload never costs the user their current resume.
 */
export async function uploadResume(userId: string, file: File): Promise<ResumeSummary> {
  if (file.size === 0) throw new AppError("VALIDATION", RESUME_MESSAGES.empty);
  if (file.size > FILE_LIMITS.maxUploadBytes) throw new AppError("VALIDATION", RESUME_MESSAGES.tooLarge);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectResumeType(bytes);
  if (!type) throw new AppError("VALIDATION", RESUME_MESSAGES.wrongType);

  const previous = await listRows(userId);
  const supabase = await createClient();
  const id = randomUUID();
  const path = `${resumeFolder(userId)}${id}/${safeResumeFileName(file.name, type)}`;
  const { error: storageError } = await supabase.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: RESUME_MIME[type], upsert: false });
  if (storageError) {
    logger.error("resumes.storage_upload_failed", { reason: storageError.message });
    throw new AppError("INTERNAL", "Your resume was not uploaded. Try again in a moment.");
  }

  // Not primary yet: the partial unique index allows one primary per user, and the old one still holds it.
  const { data, error: insertError } = await supabase
    .from("resumes")
    .insert({
      id,
      user_id: userId,
      file_path: path,
      original_filename: displayFileName(file.name),
      mime_type: RESUME_MIME[type],
      is_primary: false,
    })
    .select(COLUMNS)
    .single();
  if (insertError || !data) {
    logger.error("resumes.insert_failed", { code: insertError?.code });
    // Do not leave an unlisted copy of the user's resume behind.
    await supabase.storage.from(BUCKET).remove([path]);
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
    if (primaryError) logger.error("resumes.primary_set_failed", { resumeId: id, code: primaryError.code });
  } else {
    logger.warn("resumes.replace_incomplete", { resumeId: id });
  }

  logger.info("resumes.uploaded", { resumeId: id, type, bytes: file.size, replaced: previous.length });
  return toSummary(data as ResumeRow);
}

/** Deletes the user's resume (file first, then row). */
export async function deleteResume(userId: string, resumeId: string): Promise<void> {
  const row = await getOwnResume(userId, resumeId);
  await removeResume(userId, row);
  logger.info("resumes.deleted", { resumeId });
}

/** A short-lived link that downloads the file under its original name. */
export async function createResumeDownloadUrl(userId: string, resumeId: string): Promise<string> {
  const row = await getOwnResume(userId, resumeId);
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(row.file_path, RESUMES.signedUrlSeconds, { download: row.original_filename });
  if (error || !data?.signedUrl) {
    logger.error("resumes.signed_url_failed", { reason: error?.message });
    throw new AppError("INTERNAL", "The download link could not be created. Try again in a moment.");
  }
  return data.signedUrl;
}
