import type { Metadata } from "next";
import Link from "next/link";
import { PreferencesForm } from "@/components/features/onboarding/preferences-form";
import { ONBOARDING_STEPS, Stepper } from "@/components/features/onboarding/stepper";
import { PlannedScreen } from "@/components/features/planned-screen";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { requireUser } from "@/server/services/auth";
import type { CandidateProfile } from "@/types/domain";

export const metadata: Metadata = { title: "Set up your profile" };

const STEP_COPY: Record<number, { title: string; taskId: string; description: string }> = {
  2: {
    title: "Upload your resume",
    taskId: "T08 and T09",
    description: "Upload a PDF or DOCX resume, then check the sections Doorstep found.",
  },
  3: {
    title: "Add your LinkedIn profile",
    taskId: "T10",
    description: "Enter your LinkedIn profile link, or upload your profile PDF or paste your profile text.",
  },
  4: {
    title: "Review your profile",
    taskId: "T10",
    description: "See your resume, LinkedIn and preferences together and resolve any differences.",
  },
  5: {
    title: "Finding jobs for you",
    taskId: "T14",
    description: "Doorstep searches job sources and ranks matches. You can leave this page while it runs.",
  },
};

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const user = await requireUser();
  const { step: stepParam } = await searchParams;
  const parsed = Number.parseInt(stepParam ?? "1", 10);
  const step = parsed >= 1 && parsed <= ONBOARDING_STEPS.length ? parsed : 1;

  const supabase = await createClient();
  const [{ data }, resumes] = await Promise.all([
    supabase.from("candidate_profiles").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("resumes").select("id", { count: "exact", head: true }),
  ]);
  const profile = data as CandidateProfile | null;

  const completed: number[] = [];
  if (profile && profile.target_roles.length > 0 && profile.target_locations.length > 0) completed.push(1);
  if ((resumes.count ?? 0) > 0) completed.push(2);

  const copy = STEP_COPY[step];

  return (
    <>
      <PageHeader
        title="Set up your profile"
        description="Each step saves as you go. You can come back later."
      />
      <Stepper current={step} completed={completed} />
      {step === 1 ? (
        <PreferencesForm
          defaults={{
            targetRoles: profile?.target_roles ?? [],
            targetLocations: profile?.target_locations ?? [],
            workModes: profile?.work_modes ?? [],
            jobTypes: profile?.job_types ?? [],
            experienceLevel: profile?.experience_level ?? undefined,
            workAuthorization: profile?.work_authorization ?? "",
          }}
        />
      ) : copy ? (
        <PlannedScreen
          title={copy.title}
          taskId={copy.taskId}
          description={copy.description}
          action={
            <Link
              href={`/onboarding?step=${Math.min(step + 1, ONBOARDING_STEPS.length)}`}
              className={cn(buttonVariants({ variant: "secondary" }))}
            >
              Continue
            </Link>
          }
        />
      ) : null}
    </>
  );
}
