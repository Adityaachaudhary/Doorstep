import { FILE_LIMITS, RESUMES } from "@/config/constants";
import { safeResumeFileName } from "./file-type";

/**
 * Direct uploads to Supabase Storage (D-056). The browser sends the file straight to Storage with a signed
 * upload token, so large files never pass through the web host (Vercel caps function bodies at 4.5 MB).
 * The server plans the path before the upload and checks the stored file by content after it.
 *
 * Paths: `{userId}/{kind}/{uploadId}/{safe file name}`. The bucket's own size limit and type list
 * (migration 0003) stop anything else at Storage; the content check on finish stops renamed files.
 */

export type UploadKind = "resume" | "linkedin";

/** Upload types by file extension, mapped to the content type the bucket accepts. */
const UPLOAD_TYPES: Record<UploadKind, Record<string, string>> = {
  resume: {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  linkedin: {
    pdf: "application/pdf",
    zip: "application/zip",
    csv: "text/csv",
  },
};

export interface UploadRequest {
  fileName: string;
  size: number;
}

export interface PlannedUpload {
  path: string;
  /** Sent with the upload; browsers report CSV and ZIP types differently, so the server decides. */
  contentType: string;
  extension: string;
}

export type UploadPlanError = "empty" | "tooLarge" | "wrongType";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

export function uploadFolder(kind: UploadKind, userId: string): string {
  return `${userId}/${kind}`;
}

export function fileExtension(fileName: string): string {
  const name = fileName.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Checks the declared name and size and picks the storage path. Nothing is trusted yet: finish re-checks. */
export function planUpload(
  kind: UploadKind,
  userId: string,
  request: UploadRequest,
  uploadId: string,
): { ok: true; upload: PlannedUpload } | { ok: false; error: UploadPlanError } {
  if (!Number.isInteger(request.size) || request.size <= 0) return { ok: false, error: "empty" };
  if (request.size > FILE_LIMITS.maxUploadBytes) return { ok: false, error: "tooLarge" };
  const extension = fileExtension(request.fileName);
  const contentType = UPLOAD_TYPES[kind][extension];
  if (!contentType) return { ok: false, error: "wrongType" };
  const name = safeResumeFileName(request.fileName, extension);
  return {
    ok: true,
    upload: { path: `${uploadFolder(kind, userId)}/${uploadId}/${name}`, contentType, extension },
  };
}

export interface UploadPath {
  uploadId: string;
  extension: string;
}

/**
 * Accepts only a path this code could have planned for this user: their own folder, a UUID upload id and a
 * clean file name with an allowed extension. Anything else is treated as not found.
 */
export function parseUploadPath(kind: UploadKind, userId: string, path: string): UploadPath | null {
  if (typeof path !== "string" || path.length > 300) return null;
  const parts = path.split("/");
  if (parts.length !== 4) return null;
  const [owner, folder, uploadId, name] = parts as [string, string, string, string];
  if (owner !== userId || folder !== kind || !UUID.test(uploadId)) return null;
  if (!SAFE_NAME.test(name) || name.length > RESUMES.maxFileNameLength || name.startsWith(".")) return null;
  const extension = fileExtension(name);
  if (!UPLOAD_TYPES[kind][extension]) return null;
  return { uploadId, extension };
}
