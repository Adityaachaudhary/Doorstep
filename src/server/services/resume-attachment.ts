import "server-only";
import { toStructuredProfile, isEmptyProfile } from "@/lib/documents/resume-structure";
import { renderResumePdf } from "@/lib/documents/pdf";
import { AppError } from "@/lib/errors";
import { MAX_ATTACHMENT_BYTES } from "@/lib/gmail/mime";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The resume PDF an approved first email carries (task T41, D-068): the uploaded resume when it is a PDF of
 * at most 2 MB, otherwise one made from the structured resume with pdf-lib and stored under the user's
 * generated/ folder. send-outreach reads the file from storage when it sends the email.
 */

export interface PreparedAttachment {
  path: string;
  name: string;
  bytes: number;
}

const BUCKET = "documents";

/** "Asha Rao - Resume.pdf", with only characters every mail client shows safely. */
export function attachmentFileName(name: string): string {
  const clean = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ._()-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return clean ? `${clean} - Resume.pdf` : "Resume.pdf";
}

export function isPdf(bytes: Uint8Array): boolean {
  return bytes.byteLength > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";
}

export async function prepareResumeAttachment(userId: string): Promise<PreparedAttachment> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("resumes")
    .select("id,file_path,mime_type,structured")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("attachment.resume_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your resume could not be loaded. Try again in a moment.");
  }
  const resume = data as { id: string; file_path: string; mime_type: string; structured: unknown } | null;
  if (!resume) {
    throw new AppError(
      "VALIDATION",
      "Upload your resume in Profile to attach it, or turn off the resume attachment in Settings.",
    );
  }
  const profile = toStructuredProfile(resume.structured);
  const name = attachmentFileName(profile.contact.name);

  if (resume.mime_type === "application/pdf" && resume.file_path.startsWith(`${userId}/`)) {
    const file = await admin.storage.from(BUCKET).download(resume.file_path);
    if (!file.error && file.data) {
      const bytes = new Uint8Array(await file.data.arrayBuffer());
      if (bytes.byteLength <= MAX_ATTACHMENT_BYTES && isPdf(bytes)) {
        return { path: resume.file_path, name, bytes: bytes.byteLength };
      }
    }
  }

  // A DOCX upload, or a PDF over 2 MB: a clean PDF made from the structured resume.
  if (isEmptyProfile(profile)) {
    throw new AppError(
      "VALIDATION",
      "Check and save your structured resume in Profile first, so it can be attached.",
    );
  }
  const pdf = await renderResumePdf(profile);
  if (pdf.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new AppError(
      "VALIDATION",
      "Your resume is too long to attach. Turn off the attachment in Settings.",
    );
  }
  const path = `${userId}/generated/outreach-resume-${resume.id}.pdf`;
  const upload = await admin.storage
    .from(BUCKET)
    .upload(path, pdf, { contentType: "application/pdf", upsert: true });
  if (upload.error) {
    logger.error("attachment.upload_failed", { name: upload.error.name });
    throw new AppError("INTERNAL", "Your resume could not be prepared for attaching. Try again in a moment.");
  }
  return { path, name, bytes: pdf.byteLength };
}
