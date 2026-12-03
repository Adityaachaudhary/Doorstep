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
import { humanize } from "@/lib/utils";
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

export function PreferencesForm({
  defaults,
  nextHref = "/onboarding?step=2",
}: {
  defaults: Partial<PreferencesInput>;
  nextHref?: string;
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
      experienceLevel: defaults.experienceLevel,
      workAuthorization: defaults.workAuthorization ?? "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await savePreferencesAction(values);
    if (result.ok) {
      toast("Preferences saved");
      router.push(nextHref);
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
        hint="Press Enter to add each role."
        error={errors.targetRoles?.message as string | undefined}
      >
        <Controller
          control={control}
          name="targetRoles"
          render={({ field }) => (
            <TagInput
              {...fieldProps("targetRoles", {
                hint: "Press Enter to add each role.",
                error: errors.targetRoles?.message as string | undefined,
              })}
              value={field.value}
              onChange={field.onChange}
              suggestions={ROLE_SUGGESTIONS}
              placeholder="For example, Product Analyst"
            />
          )}
        />
      </Field>

      <Field
        id="targetLocations"
        label="Locations"
        hint='Include "Remote" if you want remote jobs.'
        error={errors.targetLocations?.message as string | undefined}
      >
        <Controller
          control={control}
          name="targetLocations"
          render={({ field }) => (
            <TagInput
              {...fieldProps("targetLocations", {
                hint: 'Include "Remote" if you want remote jobs.',
                error: errors.targetLocations?.message as string | undefined,
              })}
              value={field.value}
              onChange={field.onChange}
              suggestions={LOCATION_SUGGESTIONS}
              placeholder="For example, Bengaluru"
            />
          )}
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-body-sm font-semibold">Work mode</legend>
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
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-body-sm font-semibold">Job type</legend>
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
      </fieldset>

      <Field
        id="experienceLevel"
        label="Experience level"
        error={errors.experienceLevel?.message ? "Choose your experience level." : undefined}
      >
        <Select
          {...fieldProps("experienceLevel", { error: errors.experienceLevel?.message ? "x" : undefined })}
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
        hint="For example, F-1 OPT, citizen, or needs sponsorship. Share only if you want us to consider it. You can clear it any time."
      >
        <Input {...fieldProps("workAuthorization", { hint: "x" })} {...register("workAuthorization")} />
      </Field>

      <div>
        <Button type="submit" size="lg" loading={isSubmitting}>
          Save and continue
        </Button>
      </div>
    </form>
  );
}
