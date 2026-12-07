/**
 * Onboarding progress (docs/appflow.md section 4, PRD 7.1). Pure, so the onboarding page and the dashboard
 * checklist always agree on what is done and what is missing.
 */

export type OnboardingStep = 1 | 2 | 3 | 4 | 5;

export interface OnboardingFacts {
  preferences: {
    targetRoles: string[];
    targetLocations: string[];
    experienceLevel: string | null;
  } | null;
  resumeCount: number;
  linkedinCount: number;
  /** The merged search profile has been generated (step 4). */
  searchProfileReady: boolean;
  completedSearchRuns: number;
}

export interface ChecklistItem {
  step: OnboardingStep;
  label: string;
  href: string;
}

export interface OnboardingStatus {
  completed: OnboardingStep[];
  /** Where "Continue setup" should take the user; null once everything is done. */
  nextStep: OnboardingStep | null;
  /** Required items still missing, in order. LinkedIn is recommended, not required. */
  missing: ChecklistItem[];
  done: boolean;
}

/** Step 1 is complete when every required preference is set. Work mode and job type may stay empty (any). */
export function preferencesComplete(p: OnboardingFacts["preferences"]): boolean {
  return Boolean(p && p.targetRoles.length > 0 && p.targetLocations.length > 0 && p.experienceLevel);
}

const href = (step: OnboardingStep) => `/onboarding?step=${step}`;

export function getOnboardingStatus(facts: OnboardingFacts): OnboardingStatus {
  const hasPreferences = preferencesComplete(facts.preferences);
  const hasResume = facts.resumeCount > 0;
  const hasLinkedin = facts.linkedinCount > 0;
  const jobsReady = facts.completedSearchRuns > 0;

  const completed: OnboardingStep[] = [];
  if (hasPreferences) completed.push(1);
  if (hasResume) completed.push(2);
  if (hasLinkedin) completed.push(3);
  if (facts.searchProfileReady) completed.push(4);
  if (jobsReady) completed.push(5);

  const missing: ChecklistItem[] = [];
  if (!hasPreferences)
    missing.push({ step: 1, label: "Tell us the roles, locations and level you want", href: href(1) });
  // The job search needs at least a resume or LinkedIn data (appflow section 3).
  if (!hasResume && !hasLinkedin)
    missing.push({ step: 2, label: "Upload your resume or add your LinkedIn profile", href: href(2) });
  if (!facts.searchProfileReady)
    missing.push({ step: 4, label: "Review your combined profile", href: href(4) });
  if (!jobsReady) missing.push({ step: 5, label: "Run your first job search", href: href(5) });

  let nextStep: OnboardingStep | null;
  if (!hasPreferences) nextStep = 1;
  else if (!hasResume && !hasLinkedin) nextStep = 2;
  // A resume without LinkedIn data still passes through the LinkedIn step, which the user may skip.
  else if (!facts.searchProfileReady) nextStep = hasLinkedin ? 4 : 3;
  else if (!jobsReady) nextStep = 5;
  else nextStep = null;

  return { completed, nextStep, missing, done: nextStep === null };
}
