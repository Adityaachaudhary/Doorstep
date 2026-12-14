import { describe, expect, it } from "vitest";
import { MATCH_WEIGHTS } from "@/config/constants";
import { decideRoute } from "@/lib/matching/categorize";
import { scoreJob } from "@/lib/matching/score";
import {
  buildSearchProfile,
  estimateYears,
  findProfileConflicts,
  inferSeniority,
  type Preferences,
} from "@/lib/matching/search-profile";
import { emptyProfile, structuredProfileSchema } from "@/lib/ai/schemas/profile";

const prefs: Preferences = {
  targetRoles: ["Product Analyst"],
  targetLocations: ["Bengaluru", "Remote"],
  workModes: ["hybrid", "remote"],
  jobTypes: ["full_time"],
  experienceLevel: "entry",
};

const resume = structuredProfileSchema.parse({
  contact: { name: "Ann Rao", location: "Bengaluru" },
  skills: ["SQL", "Python", "Excel", "Tableau"],
  experience: [{ company: "X", title: "Data Analyst", start: "2023", end: "2025", bullets: [] }],
});

describe("config", () => {
  it("match weights add up to 100", () => {
    expect(Object.values(MATCH_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe("buildSearchProfile", () => {
  const profile = buildSearchProfile({
    preferences: prefs,
    profile: resume,
    now: new Date("2026-06-01"),
  });

  it("merges target roles and recent titles without duplicates", () => {
    expect(profile.titles).toEqual(["Product Analyst", "Data Analyst"]);
  });
  it("keeps skills and locations", () => {
    expect(profile.skills).toContain("SQL");
    expect(profile.locations).toEqual(["Bengaluru", "Remote"]);
  });
  it("uses the stated experience level", () => {
    expect(profile.seniority).toBe("entry");
  });
  it("builds queries within the limit", () => {
    expect(profile.queries.length).toBeGreaterThan(0);
    expect(profile.queries.length).toBeLessThanOrEqual(8);
  });
  it("infers seniority from dates when none is stated", () => {
    const p = buildSearchProfile({
      preferences: { ...prefs, experienceLevel: null },
      profile: resume,
      now: new Date("2026-06-01"),
    });
    expect(p.seniority).toBe("mid");
  });
});

describe("experience helpers", () => {
  it("estimates years from the earliest start", () => {
    expect(estimateYears(resume, new Date("2026-06-01"))).toBe(3);
    expect(estimateYears(emptyProfile())).toBeNull();
  });
  it("maps years to seniority", () => {
    expect(inferSeniority(0)).toBe("entry");
    expect(inferSeniority(2)).toBe("mid");
    expect(inferSeniority(8)).toBe("senior");
    expect(inferSeniority(null)).toBeNull();
  });
});

describe("findProfileConflicts", () => {
  it("lists differing titles and locations", () => {
    const linkedin = structuredProfileSchema.parse({
      contact: { name: "Ann Rao", location: "Pune" },
      experience: [{ title: "Business Analyst" }],
    });
    const conflicts = findProfileConflicts(resume, linkedin);
    expect(conflicts.map((c) => c.field).sort()).toEqual(["current_title", "location"]);
  });
  it("returns nothing when one source is missing", () => {
    expect(findProfileConflicts(resume, null)).toEqual([]);
  });
});

describe("scoreJob", () => {
  const now = new Date("2026-06-10T00:00:00Z");
  const profile = buildSearchProfile({ preferences: prefs, profile: resume, now });

  it("scores a strong match high", () => {
    const result = scoreJob(
      {
        title: "Product Analyst",
        description: "SQL, Python and dashboards",
        location: "Bengaluru, India",
        workMode: "hybrid",
        jobType: "full_time",
        experienceLevel: "entry",
        postedAt: new Date("2026-06-09T00:00:00Z"),
      },
      profile,
      prefs,
      now,
    );
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it("scores an unrelated job low", () => {
    const result = scoreJob(
      {
        title: "Warehouse Supervisor",
        description: "Manage a team on the floor",
        location: "Berlin, Germany",
        workMode: "onsite",
        jobType: "contract",
        experienceLevel: "senior",
        postedAt: new Date("2026-04-01T00:00:00Z"),
      },
      profile,
      prefs,
      now,
    );
    expect(result.score).toBeLessThan(35);
  });

  it("rewards remote jobs when the user wants remote", () => {
    const base = { title: "Data Analyst", description: "SQL", jobType: "full_time" as const, postedAt: now };
    const remote = scoreJob({ ...base, location: "Remote", workMode: "remote" }, profile, prefs, now).score;
    const far = scoreJob({ ...base, location: "Oslo", workMode: "onsite" }, profile, prefs, now).score;
    expect(remote).toBeGreaterThan(far);
  });

  it("stays within 0 to 100", () => {
    const s = scoreJob({ title: "", description: "" }, profile, prefs, now).score;
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThanOrEqual(100);
  });
});

describe("decideRoute", () => {
  const matched = new Date("2026-06-01T00:00:00Z");
  const base = { firstMatchedAt: matched, maxPendingHours: 24 };

  it("is outreach when a valid contact exists", () => {
    expect(decideRoute({ ...base, lookupStatus: "found", contacts: [{ emailStatus: "valid" }] })).toBe(
      "outreach",
    );
  });
  it("is direct_apply when only risky or invalid contacts exist", () => {
    expect(
      decideRoute({
        ...base,
        lookupStatus: "found",
        contacts: [{ emailStatus: "risky" }, { emailStatus: "invalid" }],
      }),
    ).toBe("direct_apply");
  });
  it("is direct_apply when nothing was found", () => {
    expect(decideRoute({ ...base, lookupStatus: "not_found", contacts: [] })).toBe("direct_apply");
  });
  it("stays pending while the lookup is recent", () => {
    expect(
      decideRoute({ ...base, lookupStatus: "pending", contacts: [], now: new Date("2026-06-01T05:00:00Z") }),
    ).toBe("pending");
  });
  it("falls back to direct_apply after the pending timeout", () => {
    expect(
      decideRoute({ ...base, lookupStatus: "pending", contacts: [], now: new Date("2026-06-02T01:00:00Z") }),
    ).toBe("direct_apply");
  });
  it("keeps a failed lookup pending (it is tried again) until the timeout", () => {
    const early = new Date("2026-06-01T05:00:00Z");
    const late = new Date("2026-06-02T01:00:00Z");
    expect(decideRoute({ ...base, lookupStatus: "error", contacts: [], now: early })).toBe("pending");
    expect(decideRoute({ ...base, lookupStatus: "error", contacts: [], now: late })).toBe("direct_apply");
  });
  it("is direct_apply at once for a job without a company domain", () => {
    expect(decideRoute({ ...base, lookupStatus: null, contacts: [], now: matched })).toBe("direct_apply");
  });
});
