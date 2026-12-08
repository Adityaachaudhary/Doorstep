import "server-only";
import mammoth from "mammoth";
import { extractText as extractPdfText, getDocumentProxy } from "unpdf";
import { RESUME_PARSING } from "@/config/constants";
import { AppError } from "@/lib/errors";
import type { ResumeFileType } from "./file-type";

/**
 * Text extraction for resumes (task T09). Libraries: `unpdf` for PDF (bundles a serverless PDF.js build,
 * runs on Node, Vercel and Cloudflare Workers) and `mammoth` for DOCX (pure JavaScript). Recorded in
 * docs/Memory.md. Server only: the text is the user's resume and never goes to the browser from here.
 */

export const PARSE_MESSAGES = {
  noText:
    "We could not read any text in this file. It may be a scanned image. Paste your resume text instead, or upload a different file.",
  failed: "We could not read this file. Paste your resume text instead, or upload a different file.",
} as const;

/** Tidies extracted or pasted text: one style of line break, no control characters, no long blank runs. */
export function normalizeResumeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, RESUME_PARSING.maxTextChars);
}

/** True when the text has enough letters to be a resume rather than noise from a scanned image. */
export function hasUsableText(text: string): boolean {
  return (text.match(/\p{L}/gu)?.length ?? 0) >= RESUME_PARSING.minLetters;
}

async function readPdf(bytes: Uint8Array): Promise<string> {
  // PDF.js may take ownership of the buffer, so give it a copy.
  const pdf = await getDocumentProxy(bytes.slice());
  try {
    const pages = Math.min(pdf.numPages, RESUME_PARSING.maxPdfPages);
    const { text } = await extractPdfText(pdf, {
      pages: Array.from({ length: pages }, (_, i) => i + 1),
    });
    return text.join("\n\n");
  } finally {
    await pdf.cleanup();
  }
}

async function readDocx(bytes: Uint8Array): Promise<string> {
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return value;
}

/**
 * Returns the normalized text of a PDF or DOCX. Throws VALIDATION with a paste-or-retry message when the
 * file cannot be read or holds no usable text, so the UI can offer the paste path.
 */
export async function extractResumeText(bytes: Uint8Array, type: ResumeFileType): Promise<string> {
  let raw: string;
  try {
    raw = type === "pdf" ? await readPdf(bytes) : await readDocx(bytes);
  } catch (error) {
    throw new AppError("VALIDATION", PARSE_MESSAGES.failed, error);
  }
  const text = normalizeResumeText(raw);
  if (!hasUsableText(text)) throw new AppError("VALIDATION", PARSE_MESSAGES.noText);
  return text;
}
