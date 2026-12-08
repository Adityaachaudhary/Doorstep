import "server-only";
import { RESUME_PARSING } from "@/config/constants";
import { getLLM, type LLMProvider } from "@/lib/ai";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { RESUME_MIME } from "@/lib/documents/file-type";
import { extractResumeText, hasUsableText, normalizeResumeText } from "@/lib/documents/parse";
import { isEmptyProfile, toStructuredProfile } from "@/lib/documents/resume-structure";
import { structureResumeText } from "@/lib/documents/structure";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import type { ResumeEditorInput } from "@/lib/validation/resume";
import { resumeFolder } from "./resumes";

/**
 * Resume reading (task T09): stored file -> text -> structured profile the user reviews and saves.
 * Logs carry ids, sizes and outcomes only; never resume text (rules.md section 11).
 */

const BUCKET = "documents";

export const READ_MESSAGES = {
  pasteTooShort: `Paste the full text of your resume (at least ${RESUME_PARSING.minPastedChars} characters).`,
  pasteNoText: "This does not look like resume text. Paste the text of your resume.",
} as const;

/** How far reading got, so the page can show the right next step. */
export type ResumeReadState =
  /** Just uploaded: nothing read yet. The page starts reading straight away. */
  | "unread"
  /** Text could not be read from the file: offer paste or a different file. */
  | "needs_text"
  /** Text is stored but has not been structured yet (or reading was interrupted). */
  | "needs_structure"
  /** Text is stored; automatic structuring is switched off (no AI key), so the user fills the form. */
  | "manual"
  /** The model failed; offer to try again, or fill the form. */
  | "ai_failed"
  /** A structured draft exists: show the editor. */
  | "ready";

export interface ResumeDetails {
  resumeId: string;
  fileName: string;
  state: ResumeReadState;
  profile: StructuredProfile;
  /** Set right after reading: names that were not found in the resume text, for the user to check. */
  unverified: string[];
}

interface ParseRow {
  id: string;
  user_id: string;
  file_path: string;
  original_filename: string;
  mime_type: string;
  parsed_text: string;
  structured: unknown;
}

const COLUMNS = "id,user_id,file_path,original_filename,mime_type,parsed_text,structured";

async function getRow(userId: string, resumeId: string): Promise<ParseRow> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select(COLUMNS)
    .eq("id", resumeId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("resume_read.get_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your resume could not be loaded. Try again in a moment.");
  }
  const row = data as ParseRow | null;
  if (!row || !row.file_path.startsWith(resumeFolder(userId))) {
    throw new AppError("NOT_FOUND", "This resume no longer exists.");
  }
  return row;
}

async function update(
  userId: string,
  resumeId: string,
  values: Partial<Pick<ParseRow, "parsed_text">> & { structured?: StructuredProfile },
) {
  const supabase = await createClient();
  const { error } = await supabase.from("resumes").update(values).eq("id", resumeId).eq("user_id", userId);
  if (error) {
    logger.error("resume_read.save_failed", { docId: resumeId, code: error.code });
    throw new AppError("INTERNAL", "Your resume details were not saved. Try again in a moment.");
  }
}

function stateOf(row: ParseRow): ResumeReadState {
  if (!row.parsed_text) return "unread";
  return isEmptyProfile(toStructuredProfile(row.structured)) ? "needs_structure" : "ready";
}

function details(row: ParseRow, state: ResumeReadState, unverified: string[] = []): ResumeDetails {
  return {
    resumeId: row.id,
    fileName: row.original_filename,
    state,
    profile: toStructuredProfile(row.structured),
    unverified,
  };
}

/** The user's current resume with its reading state, or null when there is none. */
export async function getResumeDetails(userId: string): Promise<ResumeDetails | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("resumes")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("resume_read.list_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your resume could not be loaded.");
  }
  if (!data) return null;
  const row = data as ParseRow;
  return details(row, stateOf(row));
}

async function extractFromFile(row: ParseRow): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(BUCKET).download(row.file_path);
  if (error || !data) {
    logger.error("resume_read.download_failed", { docId: row.id, reason: error?.message });
    throw new AppError("INTERNAL", "Your resume file could not be opened. Try again in a moment.");
  }
  const type = row.mime_type === RESUME_MIME.pdf ? "pdf" : "docx";
  const started = Date.now();
  try {
    const text = await extractResumeText(new Uint8Array(await data.arrayBuffer()), type);
    logger.info("resume_read.extracted", {
      docId: row.id,
      type,
      chars: text.length,
      ms: Date.now() - started,
    });
    return text;
  } catch (error) {
    if (error instanceof AppError && error.code === "VALIDATION") {
      logger.info("resume_read.no_text", { docId: row.id, type, ms: Date.now() - started });
      return null;
    }
    throw error;
  }
}

/** Structures stored text and saves the draft. Never throws for AI problems: they become a state. */
async function structureAndSave(
  userId: string,
  row: ParseRow,
  text: string,
  llm?: LLMProvider,
): Promise<ResumeDetails> {
  let provider: LLMProvider;
  try {
    provider = llm ?? getLLM();
  } catch (error) {
    if (error instanceof AppError && error.code === "FEATURE_DISABLED") return details(row, "manual");
    throw error;
  }
  try {
    const { profile, unverified } = await structureResumeText(provider, text);
    await update(userId, row.id, { structured: profile });
    logger.info("resume_read.structured", {
      resumeId: row.id,
      roles: profile.experience.length,
      unverified: unverified.length,
    });
    return { ...details({ ...row, structured: profile }, "ready"), unverified };
  } catch (error) {
    if (error instanceof AppError && error.code === "INTERNAL") throw error;
    logger.warn("resume_read.structure_failed", {
      docId: row.id,
      code: error instanceof AppError ? error.code : "UNKNOWN",
    });
    return details(row, "ai_failed");
  }
}

/**
 * Reads the stored file (if its text is not stored yet) and structures it. Called right after upload and
 * by "Try again". An existing structured draft is replaced only when `restructure` is set.
 */
export async function readResume(
  userId: string,
  resumeId: string,
  opts: { restructure?: boolean; llm?: LLMProvider } = {},
): Promise<ResumeDetails> {
  const row = await getRow(userId, resumeId);
  let text = row.parsed_text;
  if (!text) {
    const extracted = await extractFromFile(row);
    if (!extracted) return details(row, "needs_text");
    await update(userId, row.id, { parsed_text: extracted });
    text = extracted;
  }
  const current = { ...row, parsed_text: text };
  if (!opts.restructure && stateOf(current) === "ready") return details(current, "ready");
  return structureAndSave(userId, current, text, opts.llm);
}

/** The paste path when the file has no readable text: store the pasted text, then structure it. */
export async function savePastedResumeText(
  userId: string,
  resumeId: string,
  pasted: string,
  llm?: LLMProvider,
): Promise<ResumeDetails> {
  const text = normalizeResumeText(pasted);
  if (text.length < RESUME_PARSING.minPastedChars)
    throw new AppError("VALIDATION", READ_MESSAGES.pasteTooShort);
  if (!hasUsableText(text)) throw new AppError("VALIDATION", READ_MESSAGES.pasteNoText);
  const row = await getRow(userId, resumeId);
  await update(userId, row.id, { parsed_text: text });
  logger.info("resume_read.pasted", { docId: row.id, chars: text.length });
  return structureAndSave(userId, { ...row, parsed_text: text }, text, llm);
}

/** Saves the user's reviewed and edited resume details (the confirm step). */
export async function saveResumeDetails(
  userId: string,
  resumeId: string,
  input: ResumeEditorInput,
): Promise<void> {
  const row = await getRow(userId, resumeId);
  const profile = toStructuredProfile(input);
  await update(userId, row.id, { structured: profile });
  logger.info("resume_read.confirmed", { docId: row.id, roles: profile.experience.length });
}
