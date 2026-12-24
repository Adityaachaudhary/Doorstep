import "server-only";
import { z } from "zod";
import type { WritingRule, WritingRuleKind } from "@/lib/ai/prompts/outreach-draft";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createClient } from "@/lib/supabase/server";

/**
 * The user's writing rules (task T41, D-068): one per kind, saved from the draft editor and listed in
 * Settings. A new rule of a kind replaces the old one. Drafts follow them; the draft check treats them as
 * true facts about the user. Owner-only through RLS.
 */

export const WRITING_RULE_KINDS = ["sign_off", "fact", "avoid", "subject_style", "other"] as const;

export const writingRuleSchema = z.object({
  kind: z.enum(WRITING_RULE_KINDS),
  text: z
    .string()
    .transform((t) => t.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, "Write the rule first.").max(300, "Keep a rule under 300 characters.")),
});

export interface SavedWritingRule extends WritingRule {
  id: string;
  updatedAt: string;
}

export async function listWritingRules(userId: string): Promise<SavedWritingRule[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_writing_rules")
    .select("id,kind,text,updated_at")
    .eq("user_id", userId)
    .order("kind");
  if (error) {
    logger.error("rules.list_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your writing rules could not be loaded.");
  }
  return ((data ?? []) as Array<{ id: string; kind: WritingRuleKind; text: string; updated_at: string }>).map(
    (r) => ({ id: r.id, kind: r.kind, text: r.text, updatedAt: r.updated_at }),
  );
}

export async function saveWritingRule(
  userId: string,
  rule: z.infer<typeof writingRuleSchema>,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("user_writing_rules")
    .upsert({ user_id: userId, kind: rule.kind, text: rule.text }, { onConflict: "user_id,kind" });
  if (error) {
    logger.error("rules.save_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your rule could not be saved. Try again in a moment.");
  }
}

export async function deleteWritingRule(userId: string, id: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("user_writing_rules").delete().eq("id", id).eq("user_id", userId);
  if (error) {
    logger.error("rules.delete_failed", { code: error.code });
    throw new AppError("INTERNAL", "That rule could not be removed.");
  }
}

export async function getAttachResume(userId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("candidate_profiles")
    .select("attach_resume")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as { attach_resume?: boolean } | null)?.attach_resume ?? false;
}

export async function setAttachResume(userId: string, enabled: boolean): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("candidate_profiles")
    .update({ attach_resume: enabled })
    .eq("user_id", userId)
    .select("user_id");
  if (error) {
    logger.error("rules.attach_setting_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your setting could not be saved. Try again in a moment.");
  }
  if (!data || data.length === 0) {
    throw new AppError("CONFLICT", "Finish setting up your profile first, then change this setting.");
  }
}
