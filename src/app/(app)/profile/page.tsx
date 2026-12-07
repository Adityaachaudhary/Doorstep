import type { Metadata } from "next";
import { PlannedScreen } from "@/components/features/planned-screen";
import { PreferencesForm } from "@/components/features/onboarding/preferences-form";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/server/services/auth";
import type { CandidateProfile } from "@/types/domain";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("candidate_profiles").select("*").eq("user_id", user.id).maybeSingle();
  const profile = data as CandidateProfile | null;

  return (
    <>
      <PageHeader
        title="Profile"
        description="Your preferences, resume, LinkedIn information and ATS check."
      />
      <Tabs defaultValue="preferences">
        <TabsList className="mb-6">
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
          <TabsTrigger value="resume">Resume</TabsTrigger>
          <TabsTrigger value="linkedin">LinkedIn</TabsTrigger>
          <TabsTrigger value="ats">ATS check</TabsTrigger>
        </TabsList>
        <TabsContent value="preferences">
          <PreferencesForm
            nextHref="/profile"
            submitLabel="Save preferences"
            defaults={{
              targetRoles: profile?.target_roles ?? [],
              targetLocations: profile?.target_locations ?? [],
              workModes: profile?.work_modes ?? [],
              jobTypes: profile?.job_types ?? [],
              experienceLevel: profile?.experience_level ?? undefined,
              workAuthorization: profile?.work_authorization ?? "",
            }}
          />
        </TabsContent>
        <TabsContent value="resume">
          <PlannedScreen
            title="Your resume"
            taskId="T08 and T09"
            description="Upload, parse and edit your resume."
          />
        </TabsContent>
        <TabsContent value="linkedin">
          <PlannedScreen
            title="Your LinkedIn information"
            taskId="T10"
            description="Add your LinkedIn profile link, or upload or paste your profile."
          />
        </TabsContent>
        <TabsContent value="ats">
          <PlannedScreen
            title="ATS check"
            taskId="T11"
            description="See how well applicant tracking systems can read your resume."
          />
        </TabsContent>
      </Tabs>
    </>
  );
}
