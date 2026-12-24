"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Controller, useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, fieldProps } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { TagInput } from "@/components/ui/tag-input";
import { useToast } from "@/components/ui/toast";
import { PREFERENCES } from "@/config/constants";
import { humanize } from "@/lib/utils";
import { SPONSOR_COUNTRIES, SPONSOR_COUNTRY_CODES } from "@/lib/sponsors/badge";
import { preferencesSchema, type PreferencesInput } from "@/lib/validation/preferences";
import { savePreferencesAction } from "@/server/actions/profile";
import { EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES } from "@/types/domain";

const ROLE_SUGGESTIONS = [
  "Product Analyst",
  "Data Analyst",
  "Software Engineer",
  "Marketing Associate",
  "UX Designer",
];
const LOCATION_SUGGESTIONS = ["Remote", "India", "United States", "Bengaluru", "Hyderabad", "Delhi"];

/** A list field can fail as a whole (too few tags) or per item (one tag too long). Show whichever applies. */
function listError(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const whole = (error as { message?: unknown }).message;
  if (typeof whole === "string") return whole;
  for (const item of Object.values(error)) {
    const message = (item as { message?: unknown } | undefined)?.message;
    if (typeof message === "string") return message;
  }
  return undefined;
}

const HINTS = {
  targetRoles: "Press Enter to add each role.",
  targetLocations: 'Press Enter to add each location. Include "Remote" if you want remote jobs.',
  workModes: "Leave all unchecked to see every work mode.",
  jobTypes: "Leave all unchecked to see every job type.",
  workAuthorization:
    "For example, F-1 OPT, citizen, or needs sponsorship. Share it only if you want it considered. Clear the field to remove it.",
  needsSponsorship:
    'Optional. Lets you filter jobs to companies that appear in public visa sponsorship records, marked "Has sponsored before". It never promises that a job offers sponsorship.',
} as const;

export function PreferencesForm({
  defaults,
  nextHref = "/onboarding?step=2",
  submitLabel = "Save and continue",
}: {
  defaults: Partial<PreferencesInput>;
  /** Where to go after saving. */
  nextHref?: string;
  submitLabel?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [formError, setFormError] = React.useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PreferencesInput>({
    resolver: zodResolver(preferencesSchema),
    defaultValues: {
      targetRoles: defaults.targetRoles ?? [],
      targetLocations: defaults.targetLocations ?? [],
      workModes: defaults.workModes ?? [],
      jobTypes: defaults.jobTypes ?? [],
      // "" selects the "Select one" placeholder; the schema rejects it with a clear message.
      experienceLevel: defaults.experienceLevel ?? "",
      workAuthorization: defaults.workAuthorization ?? "",
      needsSponsorship: defaults.needsSponsorship ?? [],
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await savePreferencesAction(values);
    if (result.ok) {
      toast("Preferences saved");
      router.push(nextHref);
      router.refresh();
      return;
    }
    const fields = result.error.fieldErrors ?? {};
    for (const [name, messages] of Object.entries(fields)) {
      if (name in values) setError(name as keyof PreferencesInput, { message: messages[0] });
    }
    if (Object.keys(fields).length === 0) setFormError(result.error.message);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-[720px] flex-col gap-6">
      {formError ? (
        <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-body-sm text-danger">
          {formError}
        </p>
      ) : null}

      <Field
        id="targetRoles"
        label="Roles you want"
        hint={HINTS.targetRoles}
        error={listError(errors.targetRoles)}
      >
        <Controller
          control={control}
          name="targetRoles"
          render={({ field }) => (
            <TagInput
              {...fieldProps("targetRoles", {
                hint: HINTS.targetRoles,
                error: listError(errors.targetRoles),
              })}
              value={field.value}
              onChange={field.onChange}
              maxTags={PREFERENCES.maxTags}
              suggestions={ROLE_SUGGESTIONS}
              placeholder="For example, Product Analyst"
            />
          )}
        />
      </Field>

      <Field
        id="targetLocations"
        label="Locations"
        hint={HINTS.targetLocations}
        error={listError(errors.targetLocations)}
      >
        <Controller
          control={control}
          name="targetLocations"
          render={({ field }) => (
            <TagInput
              {...fieldProps("targetLocations", {
                hint: HINTS.targetLocations,
                error: listError(errors.targetLocations),
              })}
              value={field.value}
              onChange={field.onChange}
              maxTags={PREFERENCES.maxTags}
              suggestions={LOCATION_SUGGESTIONS}
              placeholder="For example, Bengaluru"
            />
          )}
        />
      </Field>

      <fieldset className="flex flex-col gap-2" aria-describedby="workModes-hint">
        <legend className="mb-1 text-body-sm font-semibold">
          Work mode <span className="font-normal text-fg-muted">(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Controller
            control={control}
            name="workModes"
            render={({ field }) => (
              <>
                {WORK_MODES.map((mode) => (
                  <label key={mode} className="flex items-center gap-2 text-body-sm">
                    <Checkbox
                      checked={field.value.includes(mode)}
                      onCheckedChange={(checked) =>
                        field.onChange(
                          checked ? [...field.value, mode] : field.value.filter((v) => v !== mode),
                        )
                      }
                    />
                    {humanize(mode)}
                  </label>
                ))}
              </>
            )}
          />
        </div>
        <p id="workModes-hint" className="text-body-sm text-fg-muted">
          {HINTS.workModes}
        </p>
      </fieldset>

      <fieldset className="flex flex-col gap-2" aria-describedby="jobTypes-hint">
        <legend className="mb-1 text-body-sm font-semibold">
          Job type <span className="font-normal text-fg-muted">(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Controller
            control={control}
            name="jobTypes"
            render={({ field }) => (
              <>
                {JOB_TYPES.map((type) => (
                  <label key={type} className="flex items-center gap-2 text-body-sm">
                    <Checkbox
                      checked={field.value.includes(type)}
                      onCheckedChange={(checked) =>
                        field.onChange(
                          checked ? [...field.value, type] : field.value.filter((v) => v !== type),
                        )
                      }
                    />
                    {humanize(type)}
                  </label>
                ))}
              </>
            )}
          />
        </div>
        <p id="jobTypes-hint" className="text-body-sm text-fg-muted">
          {HINTS.jobTypes}
        </p>
      </fieldset>

      <Field id="experienceLevel" label="Experience level" error={errors.experienceLevel?.message}>
        <Select
          {...fieldProps("experienceLevel", { error: errors.experienceLevel?.message })}
          // Also rendered on the server, so the saved value shows before the form hydrates.
          defaultValue={defaults.experienceLevel ?? ""}
          {...register("experienceLevel")}
        >
          <option value="" disabled>
            Select one
          </option>
          {EXPERIENCE_LEVELS.map((level) => (
            <option key={level} value={level}>
              {humanize(level)}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        id="workAuthorization"
        label="Work authorization"
        optional
        hint={HINTS.workAuthorization}
        error={errors.workAuthorization?.message}
      >
        <Input
          {...fieldProps("workAuthorization", {
            hint: HINTS.workAuthorization,
            error: errors.workAuthorization?.message,
          })}
          maxLength={PREFERENCES.maxWorkAuthorizationLength}
          autoComplete="off"
          defaultValue={defaults.workAuthorization ?? ""}
          {...register("workAuthorization")}
        />
      </Field>

      <fieldset className="flex flex-col gap-2" aria-describedby="needsSponsorship-hint">
        <legend className="mb-1 text-body-sm font-semibold">
          I need a visa sponsor to work in <span className="font-normal text-fg-muted">(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Controller
            control={control}
            name="needsSponsorship"
            render={({ field }) => (
              <>
                {SPONSOR_COUNTRY_CODES.map((code) => (
                  <label key={code} className="flex items-center gap-2 text-body-sm">
                    <Checkbox
                      checked={(field.value ?? []).includes(code)}
                      onCheckedChange={(checked) =>
                        field.onChange(
                          checked
                            ? [...(field.value ?? []), code]
                            : (field.value ?? []).filter((v) => v !== code),
                        )
                      }
                    />
                    {SPONSOR_COUNTRIES[code]}
                  </label>
                ))}
              </>
            )}
          />
        </div>
        <p id="needsSponsorship-hint" className="text-body-sm text-fg-muted">
          {HINTS.needsSponsorship}
        </p>
      </fieldset>

      <div>
        <Button type="submit" size="lg" loading={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
