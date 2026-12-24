import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { PreferencesForm } from "@/components/features/onboarding/preferences-form";
import { ONBOARDING_STEPS, Stepper } from "@/components/features/onboarding/stepper";
import { LinkedInSection } from "@/components/features/linkedin/linkedin-section";
import { SearchProgress } from "@/components/features/job-search/search-progress";
import { ProfileReviewSection } from "@/components/features/onboarding/profile-review-section";
import { ResumeSection } from "@/components/features/resume/resume-section";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { PREVIEW } from "@/config/constants";
import { answersToPreferences, decodeAnswers } from "@/lib/preview/quiz";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import { loadSearchOverview } from "@/server/services/job-search";
import { getOnboardingData } from "@/server/services/onboarding";

export const metadata: Metadata = { title: "Set up your profile" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const user = await requireUser();
  const { step: stepParam } = await searchParams;
  const { profile, status } = await getOnboardingData(user.id);

  // Without a step in the URL, resume where the user left off (PRD 7.1: steps can be resumed later).
  const parsed = Number.parseInt(stepParam ?? "", 10);
  const step =
    parsed >= 1 && parsed <= ONBOARDING_STEPS.length ? parsed : (status.nextStep ?? ONBOARDING_STEPS.length);

  const searchOverview = step === 5 ? await loadSearchOverview(user.id) : null;
  // Answers from the public /start quiz (T42) fill step 1 until the user has saved preferences of their own.
  const quiz =
    step === 1 && !profile?.target_roles?.length
      ? decodeAnswers((await cookies()).get(PREVIEW.cookieName)?.value)
      : null;
  const fromQuiz = quiz ? answersToPreferences(quiz) : null;

  return (
    <>
      <PageHeader
        title="Set up your profile"
        description="Each step saves as you go. You can come back later."
      />
      <Stepper current={step} completed={status.completed} />
      {step === 1 ? (
        <PreferencesForm
          defaults={{
            targetRoles: fromQuiz?.targetRoles ?? profile?.target_roles ?? [],
            targetLocations: fromQuiz?.targetLocations ?? profile?.target_locations ?? [],
            workModes: fromQuiz?.workModes ?? profile?.work_modes ?? [],
            jobTypes: profile?.job_types ?? [],
            experienceLevel: fromQuiz?.experienceLevel ?? profile?.experience_level ?? undefined,
            workAuthorization: profile?.work_authorization ?? "",
            needsSponsorship: profile?.needs_sponsorship ?? [],
          }}
        />
      ) : step === 2 ? (
        <div className="flex flex-col gap-6">
          <ResumeSection userId={user.id} submitLabel="Save and continue" nextHref="/onboarding?step=3" />
          <div className="flex flex-wrap items-center gap-4">
            {status.completed.includes(2) ? (
              <Link href="/onboarding?step=3" className={cn(buttonVariants({ size: "lg" }))}>
                Continue
              </Link>
            ) : (
              // LinkedIn data alone is enough to search (PRD 7.2), so the resume can be added later.
              <Link
                href="/onboarding?step=3"
                className="text-body-sm text-primary underline underline-offset-4"
              >
                Continue without a resume
              </Link>
            )}
          </div>
        </div>
      ) : step === 3 ? (
        <div className="flex flex-col gap-6">
          <LinkedInSection
            userId={user.id}
            savedUrl={profile?.linkedin_url ?? null}
            submitLabel="Save and continue"
            nextHref="/onboarding?step=4"
          />
          <div>
            {/* LinkedIn is recommended, not required (appflow section 3). */}
            <Link
              href="/onboarding?step=4"
              className="text-body-sm text-primary underline underline-offset-4"
            >
              {status.completed.includes(3) ? "Continue" : "Skip for now"}
            </Link>
          </div>
        </div>
      ) : step === 4 ? (
        <ProfileReviewSection userId={user.id} />
      ) : (
        <SearchProgress overview={searchOverview} hasCompletedSearch={status.completed.includes(5)} />
      )}
    </>
  );
}
