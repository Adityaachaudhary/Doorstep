import { z } from "zod";
import { EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES } from "@/types/domain";

const tagList = (label: string) =>
  z
    .array(z.string().trim().min(1).max(80))
    .min(1, `Add at least one ${label}.`)
    .max(15, `Add up to 15 ${label}s.`);

export const preferencesSchema = z.object({
  targetRoles: tagList("role"),
  targetLocations: tagList("location"),
  workModes: z.array(z.enum(WORK_MODES as unknown as [string, ...string[]])).max(3),
  jobTypes: z.array(z.enum(JOB_TYPES as unknown as [string, ...string[]])).max(4),
  experienceLevel: z.enum(EXPERIENCE_LEVELS as unknown as [string, ...string[]]),
  /** Optional and sensitive. Blank means not provided. */
  workAuthorization: z.string().trim().max(120),
});

export type PreferencesInput = z.infer<typeof preferencesSchema>;
