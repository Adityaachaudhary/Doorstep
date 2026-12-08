import { z } from "zod";
import { ATS } from "@/config/constants";
import { atsSuggestionsPrompt } from "@/lib/ai/prompts/ats-suggestions";
import { promptPurpose } from "@/lib/ai/prompts/shared";
import type { LLMProvider } from "@/lib/ai/provider";
import type { AtsCheck } from "./ats";
import { redactContactDetails } from "./resume-structure";

const outputSchema = z.object({ suggestions: z.array(z.string()).default([]) });

/** Trims, removes empty and repeated items, and caps the count and length. */
export function cleanSuggestions(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(
      text.length > ATS.maxSuggestionChars
        ? `${text.slice(0, ATS.maxSuggestionChars - 3).trimEnd()}...`
        : text,
    );
    if (out.length >= ATS.maxSuggestions) break;
  }
  return out;
}

/**
 * Optional AI suggestions for the ATS report. Contact details are removed before the call. Throws
 * AI_FAILED when the model output stays invalid after one repair.
 */
export async function generateAtsSuggestions(
  llm: LLMProvider,
  input: { text: string; checks: AtsCheck[]; job: { title: string; description: string } | null },
): Promise<string[]> {
  const issues = input.checks
    .filter((c) => c.status === "warn" || c.status === "fail")
    .map((c) => `${c.label}: ${c.detail}`);
  const raw = await llm.generateJson({
    system: atsSuggestionsPrompt.system,
    prompt: atsSuggestionsPrompt.build({
      resumeText: redactContactDetails(input.text).text,
      issues,
      job: input.job,
    }),
    schema: outputSchema,
    maxTokens: ATS.suggestionsMaxTokens,
    purpose: promptPurpose(atsSuggestionsPrompt),
  });
  return cleanSuggestions(raw.suggestions);
}
