// GENERATED from src/lib/applications/prepare.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { PREPARATION } from "./constants.ts";
import { applicationTailorPrompt } from "./prompts-application-tailor.ts";
import { promptPurpose } from "./prompts-shared.ts";
import type { LLMProvider } from "./ai-provider.ts";
import type { StructuredProfile } from "./profile-schema.ts";
import { isEmptyProfile, toStructuredProfile } from "./resume-structure.ts";
import { AppError } from "./errors.ts";
import { candidateForPrompt, mergeTailoring, tailorOutputSchema } from "./applications-tailor.ts";
import { validateTailoring, type AiFlags } from "./applications-validate.ts";

/**
 * Prepares Apply directly applications (task T18, Architecture 5.6). Runtime-neutral: the
 * `prepare-application` Edge Function runs it with the Supabase store (prepare-store.ts); tests use fakes.
 * For each claimed row: tailor the resume and write the cover letter with one model call that sees only
 * the user's resume and the job, put the result back onto the source resume, flag unsupported facts, and
 * move the row to ready_for_review. Any failure moves it to failed (refunded, the user can retry).
 */

/** Reasons stored in direct_applications.failure_reason. The review screen explains each. */
export type PreparationFailure =
  "resume_not_structured" | "ai_failed" | "ai_disabled" | "internal" | "timeout";

export interface ClaimedApplication {
  id: string;
  job: { title: string; company: string; description: string };
  /** direct_applications.resume_snapshot: { parsed_text, structured, ... } */
  resumeSnapshot: unknown;
}

export interface PreparedApplication {
  tailoredResume: StructuredProfile;
  coverLetter: string;
  flags: AiFlags;
}

export interface PreparationStore {
  /** Claims up to `limit` rows; rows stuck past `stuckMinutes` are claimed again until `maxAttempts`. */
  claim(limit: number, stuckMinutes: number, maxAttempts: number): Promise<ClaimedApplication[]>;
  complete(id: string, result: PreparedApplication): Promise<void>;
  fail(id: string, reason: PreparationFailure): Promise<void>;
}

export interface PreparationSummary {
  claimed: number;
  ready: number;
  failed: number;
  /** Failure reasons and flag counts only: no ids, names or text. */
  results: Array<{ status: "ready" | "failed" | "unsaved"; reason?: string; flags?: number }>;
}

function snapshotOf(raw: unknown): { text: string; profile: StructuredProfile } {
  const snap = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    text: typeof snap.parsed_text === "string" ? snap.parsed_text : "",
    profile: toStructuredProfile(snap.structured),
  };
}

/** One application: tailoring, merge and validation. Throws AppError("VALIDATION") for an unusable resume. */
export async function prepareOne(llm: LLMProvider, app: ClaimedApplication): Promise<PreparedApplication> {
  const resume = snapshotOf(app.resumeSnapshot);
  if (
    isEmptyProfile(resume.profile) ||
    resume.profile.experience.length + resume.profile.skills.length === 0
  ) {
    throw new AppError("VALIDATION", "resume_not_structured");
  }

  const output = await llm.generateJson({
    system: applicationTailorPrompt.system,
    prompt: applicationTailorPrompt.build({
      candidateName: resume.profile.contact.name,
      candidateJson: candidateForPrompt(resume.profile),
      job: app.job,
    }),
    schema: tailorOutputSchema,
    maxTokens: PREPARATION.tailorMaxTokens,
    purpose: promptPurpose(applicationTailorPrompt),
  });

  const merged = mergeTailoring(resume.profile, output);
  if (!merged.coverLetter) throw new AppError("AI_FAILED", "empty cover letter");
  const flags = validateTailoring(merged, { resume, job: app.job });
  return { tailoredResume: merged.tailored, coverLetter: merged.coverLetter, flags };
}

function failureOf(error: unknown): PreparationFailure {
  if (error instanceof AppError) {
    if (error.code === "VALIDATION") return "resume_not_structured";
    if (error.code === "AI_FAILED") return "ai_failed";
    if (error.code === "FEATURE_DISABLED") return "ai_disabled";
  }
  return "internal";
}

export async function runPreparations(input: {
  llm: LLMProvider;
  store: PreparationStore;
  limit?: number;
}): Promise<PreparationSummary> {
  const claimed = await input.store.claim(
    input.limit ?? PREPARATION.applicationsPerCall,
    PREPARATION.stuckAfterMinutes,
    PREPARATION.maxAttempts,
  );
  const summary: PreparationSummary = { claimed: claimed.length, ready: 0, failed: 0, results: [] };

  for (const app of claimed) {
    let prepared: PreparedApplication;
    try {
      prepared = await prepareOne(input.llm, app);
    } catch (error) {
      const reason = failureOf(error);
      try {
        await input.store.fail(app.id, reason);
        summary.failed++;
        summary.results.push({ status: "failed", reason });
      } catch {
        // Left claimed: it is claimed again after the stuck timeout, and failed after maxAttempts.
        summary.results.push({ status: "unsaved", reason });
      }
      continue;
    }
    try {
      await input.store.complete(app.id, prepared);
      summary.ready++;
      summary.results.push({ status: "ready", flags: prepared.flags.items.length });
    } catch {
      summary.results.push({ status: "unsaved" });
    }
  }
  return summary;
}
