import "server-only";
import { RESUME_PARSING } from "@/config/constants";
import { getLLM, type LLMProvider } from "@/lib/ai";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { detectLinkedInFileType } from "@/lib/documents/file-type";
import type { UploadRequest } from "@/lib/documents/upload";
import { extractResumeText, hasUsableText, normalizeResumeText } from "@/lib/documents/parse";
import { isEmptyProfile, toStructuredProfile } from "@/lib/documents/resume-structure";
import { structureResumeText } from "@/lib/documents/structure";
import { AppError } from "@/lib/errors";
import { fetchOwnLinkedInProfile, getLinkedInProvider, parseLinkedInProfileUrl } from "@/lib/linkedin";
import { LinkedInExportError, parseLinkedInExport, profileToText } from "@/lib/linkedin/export";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";
import type { ResumeEditorInput } from "@/lib/validation/resume";
import { createUploadTicket, readUpload, removeUpload, sweepUploads, type UploadTicket } from "./uploads";

/**
 * LinkedIn import (task T10, Architecture 5.2). Sources: the profile URL (gated provider), the profile PDF,
 * the data export (ZIP or CSV, parsed without AI) and pasted text. Uploaded files go to Storage only for the
 * moment of reading (direct upload, D-056) and are removed straight after: only the extracted text and
 * structured profile are kept (data minimisation, PRD 12).
 * One active import per user; a new import replaces the old one. Logs carry ids and sizes, never content.
 */

export type LinkedInSource = "url" | "pdf" | "export" | "paste";

export type LinkedInState =
  /** Structured data exists: show the editor. */
  | "ready"
  /** Text is stored but automatic structuring is switched off (no AI key): the user fills the form. */
  | "manual"
  /** Text is stored but structuring failed or was interrupted: offer to try again, or fill the form. */
  | "needs_structure";

export interface LinkedInDetails {
  importId: string;
  source: LinkedInSource;
  state: LinkedInState;
  profile: StructuredProfile;
  /** Names the model returned that are not in the source text, for the user to check. */
  unverified: string[];
}

export const LINKEDIN_MESSAGES = {
  wrongType:
    "This file type is not supported. Upload your LinkedIn profile PDF, the data export ZIP, or one of its CSV files.",
  tooLarge: "This file is larger than 5 MB. For the data export, request only your profile information.",
  empty: "This file is empty. Choose the file again.",
  pasteTooShort: `Paste your full LinkedIn profile text (at least ${RESUME_PARSING.minPastedChars} characters).`,
  pasteNoText: "This does not look like profile text. Paste the text of your LinkedIn profile.",
} as const;

interface ImportRow {
  id: string;
  source: LinkedInSource;
  parsed_text: string;
  structured: unknown;
}

const COLUMNS = "id,source,parsed_text,structured";

function details(row: ImportRow, state?: LinkedInState, unverified: string[] = []): LinkedInDetails {
  const profile = toStructuredProfile(row.structured);
  return {
    importId: row.id,
    source: row.source,
    state: state ?? (isEmptyProfile(profile) ? "needs_structure" : "ready"),
    profile,
    unverified,
  };
}

/** The active LinkedIn import, or null. */
export async function getLinkedInDetails(userId: string): Promise<LinkedInDetails | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("linkedin_imports")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("is_active", { ascending: false })
    .order("imported_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("linkedin.get_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your LinkedIn information could not be loaded.");
  }
  return data ? details(data as ImportRow) : null;
}

/** The active import's structured profile for merging, or null when there is none or it is empty. */
export async function getLinkedInProfile(userId: string): Promise<StructuredProfile | null> {
  const current = await getLinkedInDetails(userId);
  return current && !isEmptyProfile(current.profile) ? current.profile : null;
}

/**
 * Stores a new import and makes it the only one: insert (inactive), remove older imports, then activate.
 * The old import is removed only after the new one is saved, so a failure never loses the user's data.
 */
async function storeImport(
  userId: string,
  values: { source: LinkedInSource; sourceUrl?: string; text: string; profile: StructuredProfile },
): Promise<ImportRow> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("linkedin_imports")
    .insert({
      user_id: userId,
      source: values.source,
      source_url: values.sourceUrl ?? null,
      parsed_text: values.text,
      structured: values.profile,
      is_active: false,
    })
    .select(COLUMNS)
    .single();
  if (error || !data) {
    logger.error("linkedin.insert_failed", { code: error?.code });
    throw new AppError("INTERNAL", "Your LinkedIn information was not saved. Try again in a moment.");
  }
  const row = data as ImportRow;
  const { error: deleteError } = await supabase
    .from("linkedin_imports")
    .delete()
    .eq("user_id", userId)
    .neq("id", row.id);
  if (deleteError) logger.error("linkedin.replace_failed", { importId: row.id, code: deleteError.code });
  const { error: activateError } = await supabase
    .from("linkedin_imports")
    .update({ is_active: true })
    .eq("id", row.id)
    .eq("user_id", userId);
  if (activateError) logger.error("linkedin.activate_failed", { importId: row.id, code: activateError.code });
  logger.info("linkedin.imported", { importId: row.id, source: values.source, chars: values.text.length });
  return row;
}

/** AI structuring with the same fallbacks as the resume: no key gives the manual form, failure a retry. */
async function structure(
  text: string,
  llm?: LLMProvider,
): Promise<{ profile: StructuredProfile; unverified: string[]; state: LinkedInState }> {
  let provider: LLMProvider;
  try {
    provider = llm ?? getLLM();
  } catch (error) {
    if (error instanceof AppError && error.code === "FEATURE_DISABLED") {
      return { profile: toStructuredProfile({}), unverified: [], state: "manual" };
    }
    throw error;
  }
  try {
    const { profile, unverified } = await structureResumeText(provider, text);
    return { profile, unverified, state: "ready" };
  } catch (error) {
    logger.warn("linkedin.structure_failed", { code: error instanceof AppError ? error.code : "UNKNOWN" });
    return { profile: toStructuredProfile({}), unverified: [], state: "needs_structure" };
  }
}

async function importText(
  userId: string,
  source: LinkedInSource,
  text: string,
  opts: { sourceUrl?: string; llm?: LLMProvider } = {},
): Promise<LinkedInDetails> {
  const result = await structure(text, opts.llm);
  const row = await storeImport(userId, { source, sourceUrl: opts.sourceUrl, text, profile: result.profile });
  return details({ ...row, structured: result.profile }, result.state, result.unverified);
}

/** Step 1 of a direct upload (D-056): checks the declared name and size and returns a signed upload token. */
export async function createLinkedInUploadTicket(
  userId: string,
  request: UploadRequest,
): Promise<UploadTicket> {
  return createUploadTicket("linkedin", userId, request, LINKEDIN_MESSAGES);
}

/**
 * Step 2: reads the uploaded profile PDF or data export (ZIP or CSV) from Storage, imports it, and removes
 * the file whatever happens. Only the extracted text and structured profile are kept, as before.
 */
export async function importLinkedInUpload(
  userId: string,
  path: string,
  llm?: LLMProvider,
): Promise<LinkedInDetails> {
  const upload = await readUpload("linkedin", userId, path, LINKEDIN_MESSAGES);
  try {
    return await importLinkedInBytes(userId, upload.bytes, upload.extension, llm);
  } finally {
    await removeUpload("linkedin", path);
    await sweepUploads("linkedin", userId, new Set());
  }
}

async function importLinkedInBytes(
  userId: string,
  bytes: Uint8Array,
  extension: string,
  llm?: LLMProvider,
): Promise<LinkedInDetails> {
  const type = detectLinkedInFileType(bytes);
  // The content must match the extension the user chose (a renamed file does not pass).
  if (!type || type !== extension) throw new AppError("VALIDATION", LINKEDIN_MESSAGES.wrongType);

  if (type === "pdf") {
    // VALIDATION here carries the paste-or-retry message from the resume reader.
    const text = await extractResumeText(bytes, "pdf");
    return importText(userId, "pdf", text, { llm });
  }

  // Data export: deterministic, no AI.
  try {
    const { profile, text } = await parseLinkedInExport(bytes, type);
    const row = await storeImport(userId, { source: "export", text, profile });
    return details({ ...row, structured: profile }, "ready");
  } catch (error) {
    if (error instanceof LinkedInExportError) throw new AppError("VALIDATION", error.message);
    throw error;
  }
}

export async function importLinkedInText(
  userId: string,
  pasted: string,
  llm?: LLMProvider,
): Promise<LinkedInDetails> {
  const text = normalizeResumeText(pasted);
  if (text.length < RESUME_PARSING.minPastedChars)
    throw new AppError("VALIDATION", LINKEDIN_MESSAGES.pasteTooShort);
  if (!hasUsableText(text)) throw new AppError("VALIDATION", LINKEDIN_MESSAGES.pasteNoText);
  return importText(userId, "paste", text, { llm });
}

/**
 * The URL path. The link is saved on the profile for reference either way. With the provider disabled
 * (the default) this throws FEATURE_DISABLED with a message that points to the other options.
 */
export async function importLinkedInUrl(
  userId: string,
  enteredUrl: string,
  llm?: LLMProvider,
): Promise<LinkedInDetails> {
  const provider = getLinkedInProvider();
  const supabase = await createClient();
  let fetched: Awaited<ReturnType<typeof fetchOwnLinkedInProfile>>;
  try {
    fetched = await fetchOwnLinkedInProfile(provider, enteredUrl);
  } finally {
    // Keep the canonical link for reference only (never fetched outside the provider).
    const parsed = parseLinkedInProfileUrl(enteredUrl);
    if (parsed.ok) {
      const { error } = await supabase
        .from("candidate_profiles")
        .update({ linkedin_url: parsed.url })
        .eq("user_id", userId);
      if (error) logger.error("linkedin.url_save_failed", { code: error.code });
    }
  }
  logger.info("linkedin.url_fetched", { provider: provider.id, chars: fetched.text.length });
  const text = normalizeResumeText(fetched.text);
  if (fetched.structured !== undefined) {
    const profile = toStructuredProfile(fetched.structured);
    if (!isEmptyProfile(profile)) {
      const row = await storeImport(userId, { source: "url", sourceUrl: fetched.url, text, profile });
      return details({ ...row, structured: profile }, "ready");
    }
  }
  if (!hasUsableText(text)) {
    throw new AppError(
      "PROVIDER_FAILED",
      "We could not get enough information from your LinkedIn link. Use one of the other options below.",
    );
  }
  return importText(userId, "url", text, { sourceUrl: fetched.url, llm });
}

async function getOwnImport(userId: string, importId: string): Promise<ImportRow> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("linkedin_imports")
    .select(COLUMNS)
    .eq("id", importId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("linkedin.get_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your LinkedIn information could not be loaded.");
  }
  if (!data) throw new AppError("NOT_FOUND", "This LinkedIn import no longer exists.");
  return data as ImportRow;
}

/** "Try again" after structuring failed: structures the stored text again. */
export async function restructureLinkedIn(
  userId: string,
  importId: string,
  llm?: LLMProvider,
): Promise<LinkedInDetails> {
  const row = await getOwnImport(userId, importId);
  const result = await structure(row.parsed_text, llm);
  if (result.state === "ready") {
    const supabase = await createClient();
    const { error } = await supabase
      .from("linkedin_imports")
      .update({ structured: result.profile })
      .eq("id", row.id)
      .eq("user_id", userId);
    if (error) {
      logger.error("linkedin.save_failed", { importId: row.id, code: error.code });
      throw new AppError("INTERNAL", "Your LinkedIn information was not saved. Try again in a moment.");
    }
  }
  return details({ ...row, structured: result.profile }, result.state, result.unverified);
}

/** Saves the reviewed and edited LinkedIn details. */
export async function saveLinkedInDetails(
  userId: string,
  importId: string,
  input: ResumeEditorInput,
): Promise<void> {
  const row = await getOwnImport(userId, importId);
  const profile = toStructuredProfile(input);
  const supabase = await createClient();
  const values: { structured: StructuredProfile; parsed_text?: string } = { structured: profile };
  // Export imports keep their text in step with the edited data (it is generated from it).
  if (row.source === "export") values.parsed_text = profileToText(profile);
  const { error } = await supabase
    .from("linkedin_imports")
    .update(values)
    .eq("id", row.id)
    .eq("user_id", userId);
  if (error) {
    logger.error("linkedin.save_failed", { importId: row.id, code: error.code });
    throw new AppError("INTERNAL", "Your LinkedIn information was not saved. Try again in a moment.");
  }
  logger.info("linkedin.confirmed", { importId: row.id, roles: profile.experience.length });
}

/** Removes all of the user's LinkedIn data (imports and the saved link). */
export async function deleteLinkedInData(userId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("linkedin_imports").delete().eq("user_id", userId);
  if (error) {
    logger.error("linkedin.delete_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your LinkedIn information was not removed. Try again in a moment.");
  }
  const { error: urlError } = await supabase
    .from("candidate_profiles")
    .update({ linkedin_url: null })
    .eq("user_id", userId);
  if (urlError) logger.error("linkedin.url_clear_failed", { code: urlError.code });
  logger.info("linkedin.deleted", {});
}
