import { RESUMES } from "@/config/constants";

/**
 * File type checks by content (docs/rules.md section 10, DATABASE.md section 6). The browser's reported
 * type and the file name are never trusted: a renamed file must not pass.
 */

export type ResumeFileType = "pdf" | "docx";

export const RESUME_MIME: Record<ResumeFileType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const ASCII = new TextDecoder("latin1");

/** PDF readers accept the header anywhere in the first 1024 bytes. */
const PDF_HEADER_WINDOW = 1024;
const PDF_HEADER = "%PDF-";
/** Local file header signature of a ZIP archive, which every DOCX is. */
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
/** Entry names a Word document must contain. ZIP stores entry names uncompressed, so they can be found as text. */
const DOCX_REQUIRED_ENTRIES = ["[Content_Types].xml", "word/document.xml"];

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, i) => bytes[i] === value);
}

export function detectResumeType(bytes: Uint8Array): ResumeFileType | null {
  if (bytes.length === 0) return null;
  // ZIP first: an archive whose first entry name contains "%PDF-" must not pass as a PDF.
  if (startsWith(bytes, ZIP_SIGNATURE)) {
    const text = ASCII.decode(bytes);
    return DOCX_REQUIRED_ENTRIES.every((entry) => text.includes(entry)) ? "docx" : null;
  }
  if (ASCII.decode(bytes.subarray(0, PDF_HEADER_WINDOW)).includes(PDF_HEADER)) return "pdf";
  return null;
}

/**
 * A storage-safe name that keeps the user's name recognisable: no folders, only letters, digits, dot,
 * dash and underscore, and the extension that matches the detected type (not the one the user sent).
 */
export function safeResumeFileName(originalName: string, type: ResumeFileType): string {
  const base = (originalName.split(/[\\/]/).pop() ?? "")
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, RESUMES.maxFileNameLength - type.length - 1);
  return `${base || "resume"}.${type}`;
}

/** Shown on screen and kept in the database, so control characters and folders are removed. */
export function displayFileName(originalName: string): string {
  const name = (originalName.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, RESUMES.maxFileNameLength);
  return name || "resume";
}
