import { describe, expect, it } from "vitest";
import { actionMetric, decideJobAction, limitMessage, matchReasons } from "@/lib/jobs/detail";

const base = {
  route: "direct_apply" as const,
  isActive: true,
  outreachId: null,
  applicationId: null,
  contact: null,
  usage: { planName: "Free", used: 0, limit: 3 },
};
const contact = { fullName: "Priya N", title: "Head of Product" };

describe("decideJobAction", () => {
  it("offers Write email on an Outreach job with a contact", () => {
    expect(decideJobAction({ ...base, route: "outreach", contact })).toEqual({
      kind: "write_email",
      contact,
    });
  });

  it("offers Prepare application on an Apply directly job", () => {
    expect(decideJobAction(base)).toEqual({ kind: "prepare_application", noContact: false });
  });

  it("falls back to Prepare application when an Outreach job has no visible contact", () => {
    expect(decideJobAction({ ...base, route: "outreach" })).toEqual({
      kind: "prepare_application",
      noContact: true,
    });
  });

  it("waits while the contact check runs", () => {
    expect(decideJobAction({ ...base, route: "pending", usage: null })).toEqual({ kind: "checking" });
  });

  it("links to the existing draft or application before anything else", () => {
    expect(decideJobAction({ ...base, outreachId: "o1", isActive: false })).toEqual({
      kind: "view_draft",
      href: "/outreach/o1",
    });
    expect(decideJobAction({ ...base, applicationId: "a1", usage: { ...base.usage, used: 3 } })).toEqual({
      kind: "view_application",
      href: "/applications/a1",
    });
  });

  it("offers nothing on a job that is no longer listed", () => {
    expect(decideJobAction({ ...base, isActive: false })).toEqual({ kind: "inactive" });
  });

  it("explains the plan limit instead of offering the action", () => {
    expect(decideJobAction({ ...base, usage: { planName: "Free", used: 3, limit: 3 } })).toEqual({
      kind: "limit",
      button: "Prepare application",
      message: "You have used all 3 tailored applications on the Free plan this month.",
    });
    const outreach = decideJobAction({
      ...base,
      route: "outreach",
      contact,
      usage: { planName: "Free", used: 4, limit: 3 },
    });
    expect(outreach).toMatchObject({ kind: "limit", button: "Write email" });
    expect(limitMessage("drafts_generated", { planName: "Free", used: 3, limit: 3 })).toContain(
      "email drafts",
    );
  });

  it("never limits an unlimited plan", () => {
    expect(decideJobAction({ ...base, usage: { planName: "Pro", used: 999, limit: null } }).kind).toBe(
      "prepare_application",
    );
  });
});

describe("actionMetric", () => {
  it("maps the category to the plan metric", () => {
    expect(actionMetric("outreach", true)).toBe("drafts_generated");
    expect(actionMetric("outreach", false)).toBe("tailored_applications");
    expect(actionMetric("direct_apply", false)).toBe("tailored_applications");
    expect(actionMetric("pending", false)).toBeNull();
  });
});

describe("matchReasons", () => {
  const candidate = {
    search_profile: {
      titles: ["Product Analyst"],
      skills: ["SQL", "Python", "Tableau"],
      keywords: [],
      locations: ["Bengaluru"],
      seniority: "mid",
      queries: [],
    },
    search_profile_updated_at: "2026-12-01T00:00:00Z",
    target_roles: ["Product Analyst"],
    target_locations: ["Bengaluru"],
    work_modes: ["hybrid"],
    job_types: ["full_time"],
    experience_level: "mid",
  };
  const job = {
    title: "Product Analyst",
    description: "You will use SQL and Python daily.",
    location: "Bengaluru, India",
    workMode: "hybrid",
    jobType: "full_time",
    experienceLevel: "mid",
    postedAt: new Date("2026-12-10T00:00:00Z"),
  };

  it("explains the match with the same scoring that ranked it", () => {
    expect(matchReasons(job, candidate, new Date("2026-12-14T00:00:00Z"))).toEqual([
      "Title matches your target roles",
      "Skills matched: SQL, Python",
      "Location fits your preferences",
      "Experience level fits",
    ]);
  });

  it("gives no reasons without a confirmed search profile", () => {
    expect(matchReasons(job, { ...candidate, search_profile_updated_at: null })).toEqual([]);
    expect(matchReasons(job, null)).toEqual([]);
  });
});
