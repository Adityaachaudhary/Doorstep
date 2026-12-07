import { describe, expect, it } from "vitest";
import { getOnboardingStatus, preferencesComplete, type OnboardingFacts } from "@/lib/onboarding";
import { preferencesSchema, uniqueTags } from "@/lib/validation/preferences";

const prefs = { targetRoles: ["Data Analyst"], targetLocations: ["Remote"], experienceLevel: "entry" };
const fresh: OnboardingFacts = {
  preferences: null,
  resumeCount: 0,
  linkedinCount: 0,
  searchProfileReady: false,
  completedSearchRuns: 0,
};

describe("preferencesComplete", () => {
  it("needs roles, locations and an experience level", () => {
    expect(preferencesComplete(prefs)).toBe(true);
    expect(preferencesComplete(null)).toBe(false);
    expect(preferencesComplete({ ...prefs, targetRoles: [] })).toBe(false);
    expect(preferencesComplete({ ...prefs, targetLocations: [] })).toBe(false);
    expect(preferencesComplete({ ...prefs, experienceLevel: null })).toBe(false);
  });
});

describe("getOnboardingStatus", () => {
  it("starts a new user at step 1 with everything missing", () => {
    const s = getOnboardingStatus(fresh);
    expect(s.nextStep).toBe(1);
    expect(s.completed).toEqual([]);
    expect(s.missing.map((m) => m.step)).toEqual([1, 2, 4, 5]);
    expect(s.done).toBe(false);
  });

  it("moves to the resume step once preferences are saved", () => {
    const s = getOnboardingStatus({ ...fresh, preferences: prefs });
    expect(s.nextStep).toBe(2);
    expect(s.completed).toEqual([1]);
    expect(s.missing[0]).toMatchObject({ step: 2, href: "/onboarding?step=2" });
  });

  it("sends a user with a resume but no LinkedIn data to the LinkedIn step", () => {
    const s = getOnboardingStatus({ ...fresh, preferences: prefs, resumeCount: 1 });
    expect(s.nextStep).toBe(3);
    expect(s.missing.map((m) => m.step)).toEqual([4, 5]);
  });

  it("accepts LinkedIn data instead of a resume", () => {
    const s = getOnboardingStatus({ ...fresh, preferences: prefs, linkedinCount: 1 });
    expect(s.nextStep).toBe(4);
    expect(s.completed).toEqual([1, 3]);
  });

  it("skips LinkedIn once the merged profile exists, then waits for the first search", () => {
    const s = getOnboardingStatus({ ...fresh, preferences: prefs, resumeCount: 1, searchProfileReady: true });
    expect(s.nextStep).toBe(5);
    expect(s.missing.map((m) => m.step)).toEqual([5]);
  });

  it("is done after the first completed search", () => {
    const s = getOnboardingStatus({
      preferences: prefs,
      resumeCount: 1,
      linkedinCount: 1,
      searchProfileReady: true,
      completedSearchRuns: 1,
    });
    expect(s).toMatchObject({ done: true, nextStep: null, missing: [], completed: [1, 2, 3, 4, 5] });
  });
});

describe("preferencesSchema", () => {
  const valid = {
    targetRoles: ["Data Analyst"],
    targetLocations: ["Remote"],
    workModes: [],
    jobTypes: [],
    experienceLevel: "entry",
    workAuthorization: "",
  };

  it("accepts blank work authorization and empty work modes and job types", () => {
    expect(preferencesSchema.safeParse(valid).success).toBe(true);
  });

  it("trims work authorization so spaces alone count as blank", () => {
    const r = preferencesSchema.parse({ ...valid, workAuthorization: "   " });
    expect(r.workAuthorization).toBe("");
  });

  it("requires at least one role and one location", () => {
    const r = preferencesSchema.safeParse({ ...valid, targetRoles: [], targetLocations: [] });
    expect(r.success).toBe(false);
    const fields = r.success ? {} : r.error.flatten().fieldErrors;
    expect(fields.targetRoles?.[0]).toBe("Add at least one role.");
    expect(fields.targetLocations?.[0]).toBe("Add at least one location.");
  });

  it("explains a missing experience level", () => {
    const r = preferencesSchema.safeParse({ ...valid, experienceLevel: "" });
    expect(r.success ? null : r.error.flatten().fieldErrors.experienceLevel?.[0]).toBe(
      "Choose your experience level.",
    );
  });

  it("rejects unknown enum values, too many tags and overlong text", () => {
    expect(preferencesSchema.safeParse({ ...valid, workModes: ["moon"] }).success).toBe(false);
    expect(preferencesSchema.safeParse({ ...valid, jobTypes: ["gig"] }).success).toBe(false);
    expect(
      preferencesSchema.safeParse({
        ...valid,
        targetRoles: Array.from({ length: 16 }, (_, i) => `Role ${i}`),
      }).success,
    ).toBe(false);
    expect(preferencesSchema.safeParse({ ...valid, targetRoles: ["x".repeat(81)] }).success).toBe(false);
    expect(preferencesSchema.safeParse({ ...valid, workAuthorization: "x".repeat(121) }).success).toBe(false);
  });
});

describe("uniqueTags", () => {
  it("drops repeats that differ in case or spacing, keeping the first spelling", () => {
    expect(uniqueTags(["Data Analyst", " data  analyst ", "Remote", "REMOTE", ""])).toEqual([
      "Data Analyst",
      "Remote",
    ]);
  });
});
