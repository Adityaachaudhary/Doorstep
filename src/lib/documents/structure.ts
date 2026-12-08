import { z } from "zod";
import { RESUME_PARSING } from "@/config/constants";
import { resumeStructurePrompt } from "@/lib/ai/prompts/resume-structure";
import { promptPurpose } from "@/lib/ai/prompts/shared";
import type { LLMProvider } from "@/lib/ai/provider";
import { structuredProfileSchema, type StructuredProfile } from "@/lib/ai/schemas/profile";
import {
  cleanProfile,
  dropNulls,
  findUnverifiedFacts,
  redactContactDetails,
  withContactDetails,
} from "./resume-structure";

/** What the model must return: the profile shape, with nulls tolerated (they become defaults). */
const modelOutputSchema = z.preprocess(dropNulls, structuredProfileSchema);

export interface StructuredResumeResult {
  profile: StructuredProfile;
  /** Employers, titles or schools the model returned that are not in the resume text (honesty check). */
  unverified: string[];
}

/**
 * Resume text to structured profile (Architecture 5.2). Contact details are taken out before the call and
 * filled in by code afterwards. Throws AI_FAILED when the model output stays invalid after one repair.
 */
export async function structureResumeText(llm: LLMProvider, text: string): Promise<StructuredResumeResult> {
  const redacted = redactContactDetails(text);
  const raw = await llm.generateJson({
    system: resumeStructurePrompt.system,
    prompt: resumeStructurePrompt.build({ text: redacted.text }),
    schema: modelOutputSchema,
    maxTokens: RESUME_PARSING.structureMaxTokens,
    purpose: promptPurpose(resumeStructurePrompt),
  });
  const profile = withContactDetails(cleanProfile(raw), redacted);
  return { profile, unverified: findUnverifiedFacts(profile, text) };
}
