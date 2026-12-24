// GENERATED from src/types/domain.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/** Domain types that mirror docs/DATABASE.md. Replace with generated types (`pnpm db:types`) when a Supabase project is linked. */

export type PlanTier = "free" | "pro" | "max";
export type WorkMode = "remote" | "hybrid" | "onsite";
export type JobType = "full_time" | "part_time" | "internship" | "contract";
export type ExperienceLevel = "student" | "entry" | "mid" | "senior";
export type JobRoute = "pending" | "outreach" | "direct_apply";
export type MatchState = "new" | "saved" | "hidden";
export type EmailStatus = "unknown" | "valid" | "risky" | "invalid";
export type OutreachStatus = "draft" | "approved" | "sending" | "sent" | "failed" | "cancelled";
export type DirectApplicationStatus =
  "preparing" | "ready_for_review" | "approved" | "applied" | "failed" | "cancelled";

export const WORK_MODES: readonly WorkMode[] = ["remote", "hybrid", "onsite"];
export const JOB_TYPES: readonly JobType[] = ["full_time", "part_time", "internship", "contract"];
export const EXPERIENCE_LEVELS: readonly ExperienceLevel[] = ["student", "entry", "mid", "senior"];

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  plan: PlanTier;
  onboarding_completed: boolean;
  theme_preference: "light" | "dark" | "system";
}

export interface CandidateProfile {
  user_id: string;
  target_roles: string[];
  target_locations: string[];
  work_modes: WorkMode[];
  job_types: JobType[];
  experience_level: ExperienceLevel | null;
  work_authorization: string | null;
  /** Countries where the user needs a visa sponsor (T43): "US", "GB". */
  needs_sponsorship?: string[];
  linkedin_url: string | null;
  search_profile: Record<string, unknown>;
  daily_send_cap: number;
}

export interface JobRow {
  id: string;
  source: string;
  company_name: string;
  title: string;
  location: string | null;
  country: string | null;
  work_mode: WorkMode | null;
  job_type: JobType | null;
  experience_level: ExperienceLevel | null;
  description: string;
  apply_url: string;
  posted_at: string | null;
  route: JobRoute;
}

export interface JobMatchRow {
  user_id: string;
  job_id: string;
  score: number;
  state: MatchState;
  matched_at: string;
  job: JobRow;
}
