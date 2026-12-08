"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { RadioGroup } from "@/components/ui/radio";
import { useToast } from "@/components/ui/toast";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import type { ConflictField, ProfileChoices } from "@/lib/matching/merge";
import type { Preferences, ProfileConflict, SearchProfile } from "@/lib/matching/search-profile";
import { humanize } from "@/lib/utils";
import { confirmSearchProfileAction } from "@/server/actions/linkedin";

const CONFLICT_LABEL: Record<ConflictField, string> = {
  current_title: "Current job title",
  location: "Location",
  name: "Name",
};

function List({ items, empty = "None yet" }: { items: string[]; empty?: string }) {
  return items.length ? (
    <p className="text-body-sm text-fg">{items.join(", ")}</p>
  ) : (
    <p className="text-body-sm text-fg-subtle">{empty}</p>
  );
}

function SourceCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4">
      <h3 className="text-h4">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-caption font-semibold text-fg-muted">{label}</p>
      {children}
    </div>
  );
}

function ProfileSummary({ profile }: { profile: StructuredProfile | null }) {
  if (!profile) return <p className="text-body-sm text-fg-subtle">Not added</p>;
  const current = profile.experience[0];
  return (
    <>
      <Row label="Current role">
        <List items={current ? [[current.title, current.company].filter(Boolean).join(" at ")] : []} />
      </Row>
      <Row label="Roles">
        <p className="text-body-sm text-fg">{profile.experience.length}</p>
      </Row>
      <Row label="Skills">
        <List items={profile.skills.slice(0, 8)} />
      </Row>
    </>
  );
}

/**
 * Onboarding step 4 (task T10): resume, LinkedIn and preferences side by side, the differences to resolve,
 * and the search profile Doorstep will use.
 */
export function ProfileReview({
  preferences,
  resume,
  linkedin,
  conflicts,
  initialChoices,
  searchProfile,
  confirmed,
}: {
  preferences: Preferences;
  resume: StructuredProfile | null;
  linkedin: StructuredProfile | null;
  conflicts: ProfileConflict[];
  initialChoices: ProfileChoices;
  searchProfile: SearchProfile;
  confirmed: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [choices, setChoices] = React.useState<ProfileChoices>(initialChoices);
  const [error, setError] = React.useState<string>();
  const [missing, setMissing] = React.useState<ConflictField[]>([]);
  const [pending, setPending] = React.useState(false);

  const confirm = async () => {
    const unanswered = conflicts.filter((c) => !choices[c.field]).map((c) => c.field);
    setMissing(unanswered);
    if (unanswered.length) {
      setError("Choose which value to use for each difference.");
      return;
    }
    setPending(true);
    setError(undefined);
    const result = await confirmSearchProfileAction(choices);
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    toast("Profile saved");
    router.push("/onboarding?step=5");
  };

  return (
    <div className="flex max-w-[960px] flex-col gap-8">
      <div className="grid gap-4 md:grid-cols-3">
        <SourceCard title="Preferences">
          <Row label="Target roles">
            <List items={preferences.targetRoles} />
          </Row>
          <Row label="Locations">
            <List items={preferences.targetLocations} />
          </Row>
          <Row label="Experience level">
            <List items={preferences.experienceLevel ? [humanize(preferences.experienceLevel)] : []} />
          </Row>
        </SourceCard>
        <SourceCard title="Resume">
          <ProfileSummary profile={resume} />
        </SourceCard>
        <SourceCard title="LinkedIn">
          <ProfileSummary profile={linkedin} />
        </SourceCard>
      </div>

      {conflicts.length ? (
        <section aria-labelledby="conflicts-heading" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="conflicts-heading" className="text-h4">
              Resolve differences
            </h2>
            <p className="text-body-sm text-fg-muted">
              Your resume and LinkedIn say different things. Choose the one Doorstep should use.
            </p>
          </div>
          {conflicts.map((conflict) => (
            <RadioGroup
              key={conflict.field}
              id={`conflict-${conflict.field}`}
              name={conflict.field}
              legend={CONFLICT_LABEL[conflict.field]}
              value={choices[conflict.field] ?? ""}
              error={missing.includes(conflict.field) ? "Choose one." : undefined}
              onValueChange={(value) => {
                setChoices((c) => ({ ...c, [conflict.field]: value as "resume" | "linkedin" }));
                setMissing((m) => m.filter((f) => f !== conflict.field));
              }}
              options={[
                { value: "resume", label: conflict.resumeValue, description: "From your resume" },
                { value: "linkedin", label: conflict.linkedinValue, description: "From LinkedIn" },
              ]}
              className="rounded-panel border border-line bg-surface p-4"
            />
          ))}
        </section>
      ) : null}

      <section aria-labelledby="search-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="search-heading" className="text-h4">
            What Doorstep will search for
          </h2>
          <p className="text-body-sm text-fg-muted">
            Built from your preferences, resume and LinkedIn information. Change those to change this.
          </p>
        </div>
        <div className="grid gap-4 rounded-panel border border-line bg-surface p-4 sm:grid-cols-2">
          <Row label="Job titles">
            <List items={searchProfile.titles} />
          </Row>
          <Row label="Locations">
            <List items={searchProfile.locations} />
          </Row>
          <Row label="Seniority">
            <List items={searchProfile.seniority ? [humanize(searchProfile.seniority)] : []} empty="Any" />
          </Row>
          <Row label="Skills">
            <List items={searchProfile.skills.slice(0, 15)} />
          </Row>
        </div>
      </section>

      <div className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-body-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" loading={pending} onClick={confirm}>
            {confirmed ? "Save and continue" : "Confirm and continue"}
          </Button>
        </div>
      </div>
    </div>
  );
}
