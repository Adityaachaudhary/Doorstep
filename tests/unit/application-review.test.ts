import { describe, expect, it } from "vitest";
import { structuredProfileSchema, type StructuredProfile } from "@/lib/ai/schemas/profile";
import {
  aiChanges,
  applyEdits,
  describeFlag,
  dismissFlag,
  downloadFileBase,
  failureMessage,
  flagStillPresent,
  isOpenFlag,
  openFlagCount,
  parseFlags,
  parseStatusFilter,
  refreshFlags,
  replaceSection,
  reviewControls,
  reviewEditsSchema,
  sectionLabel,
  sectionText,
  snapshotProfile,
  type ReviewFlags,
} from "@/lib/applications/review";

const original: StructuredProfile = structuredProfileSchema.parse({
  contact: { name: "Asha Rao", email: "asha@x.example" },
  headline: "Data analyst",
  summary: "Analyst with SQL experience.",
  experience: [
    {
      company: "Northwind",
      title: "Analyst",
      start: "2021",
      end: "2024",
      bullets: ["Built dashboards in SQL", "Cut report time by 30%"],
    },
    { company: "Acme", title: "Intern", start: "2020", end: "2021", bullets: ["Cleaned data"] },
  ],
  skills: ["SQL", "Python", "Excel"],
});

const tailored: StructuredProfile = {
  ...original,
  headline: "Product data analyst",
  summary: "Analyst who led a team of 12 at Globex.",
  experience: [
    { ...original.experience[0]!, bullets: ["Built dashboards in SQL", "Cut report time by 45%"] },
    original.experience[1]!,
  ],
  skills: ["Python", "SQL", "Excel"],
};

const flags: ReviewFlags = {
  version: 1,
  items: [
    { section: "summary", kind: "number", value: "12" },
    { section: "summary", kind: "name", value: "Globex" },
    { section: "experience.0", kind: "number", value: "45%" },
    { section: "skills", kind: "skill", value: "Tableau" },
  ],
};

describe("flags", () => {
  it("parses stored flags and drops unreadable items", () => {
    const parsed = parseFlags({ version: 1, items: [...flags.items, { kind: "other" }, "x"] });
    expect(parsed.items).toHaveLength(4);
    expect(parseFlags(null).items).toEqual([]);
    expect(parseFlags({ items: "nope" }).items).toEqual([]);
  });

  it("counts only numbers and names not dismissed; a skill note never blocks", () => {
    expect(openFlagCount(flags)).toBe(3);
    expect(isOpenFlag(flags.items[3]!)).toBe(false);
    const dismissed = dismissFlag(flags, 1);
    expect(dismissed.items[1]!.dismissed).toBe(true);
    expect(openFlagCount(dismissed)).toBe(2);
    expect(dismissFlag(flags, 3).items[3]!.dismissed).toBeUndefined();
  });

  it("finds the text of each section", () => {
    expect(sectionText("summary", tailored, "Dear team")).toContain("Globex");
    expect(sectionText("experience.0", tailored, "")).toContain("45%");
    expect(sectionText("experience.9", tailored, "")).toBe("");
    expect(sectionText("cover_letter", tailored, "Dear team")).toBe("Dear team");
  });

  it("knows whether a flagged value is still there", () => {
    expect(flagStillPresent({ section: "summary", kind: "number", value: "12" }, "a team of 12")).toBe(true);
    expect(flagStillPresent({ section: "summary", kind: "number", value: "12" }, "a team of 120")).toBe(
      false,
    );
    expect(flagStillPresent({ section: "summary", kind: "name", value: "Globex" }, "at globex")).toBe(true);
    expect(flagStillPresent({ section: "summary", kind: "name", value: "Globex" }, "at a startup")).toBe(
      false,
    );
  });

  it("resolves flags whose text was edited away and never adds flags for the user's own words", () => {
    const edited = { ...tailored, summary: "Analyst who led a team at Globex. Saved 99 hours." };
    const refreshed = refreshFlags(flags, edited, "Dear team");
    expect(refreshed.items.map((f) => f.value)).toEqual(["Globex", "45%", "Tableau"]);
  });

  it("keeps a dismissal when the text stays", () => {
    const refreshed = refreshFlags(dismissFlag(flags, 0), tailored, "");
    expect(refreshed.items[0]).toMatchObject({ value: "12", dismissed: true });
  });

  it("explains flags in plain language", () => {
    expect(describeFlag(flags.items[0]!)).toBe('The number "12" is not in your resume or the job posting.');
    expect(describeFlag(flags.items[2]!)).toBe('The number "45%" is not in your resume.');
    expect(describeFlag(flags.items[3]!)).toContain("left out");
    expect(sectionLabel("experience.0", tailored)).toBe("Experience: Analyst at Northwind");
    expect(sectionLabel("cover_letter", tailored)).toBe("Cover letter");
  });
});

describe("what the AI changed", () => {
  it("marks the headline, summary, changed bullets and skill order", () => {
    const changes = aiChanges(original, tailored);
    expect(changes.headline).toBe(true);
    expect(changes.summary).toBe(true);
    expect(changes.bullets).toEqual([[false, true], [false]]);
    expect(changes.skillsReordered).toBe(true);
    expect(aiChanges(original, original)).toMatchObject({
      headline: false,
      summary: false,
      skillsReordered: false,
    });
  });

  it("reads the resume the application was prepared from", () => {
    expect(snapshotProfile({ structured: original }).experience).toHaveLength(2);
    expect(snapshotProfile(null).experience).toEqual([]);
  });
});

describe("edits", () => {
  const edits = {
    headline: "Analyst",
    summary: "Short summary.",
    experience: [["  One  ", "", "Two"], ["Three"]],
    skills: ["SQL", "sql", "Go"],
    coverLetter: "Dear team",
  };

  it("applies the text but keeps companies, titles, dates and contact details", () => {
    const next = applyEdits(tailored, edits);
    expect(next.experience[0]).toMatchObject({ company: "Northwind", title: "Analyst", start: "2021" });
    expect(next.experience[0]!.bullets).toEqual(["One", "Two"]);
    expect(next.skills).toEqual(["SQL", "Go"]);
    expect(next.contact.email).toBe("asha@x.example");
  });

  it("validates lengths and an empty cover letter", () => {
    expect(reviewEditsSchema.safeParse(edits).success).toBe(true);
    expect(reviewEditsSchema.safeParse({ ...edits, coverLetter: "  " }).success).toBe(false);
    expect(reviewEditsSchema.safeParse({ ...edits, experience: [["x".repeat(401)]] }).success).toBe(false);
  });
});

describe("writing a section again", () => {
  const current = { tailored, coverLetter: "Old letter", flags };
  const fresh = {
    tailoredResume: {
      ...original,
      headline: "New headline",
      summary: "New summary",
      experience: [
        { ...original.experience[0]!, bullets: ["New point"] },
        { ...original.experience[1]!, bullets: ["Other point"] },
      ],
    },
    coverLetter: "New letter",
    flags: {
      version: 1 as const,
      items: [
        { section: "summary", kind: "name" as const, value: "Initech" },
        { section: "experience.1", kind: "number" as const, value: "7" },
        { section: "cover_letter", kind: "name" as const, value: "Hooli" },
      ],
    },
  };

  it("replaces only the headline and summary, with their flags", () => {
    const next = replaceSection("summary", current, fresh);
    expect(next.tailored.headline).toBe("New headline");
    expect(next.tailored.experience[0]!.bullets).toEqual(tailored.experience[0]!.bullets);
    expect(next.coverLetter).toBe("Old letter");
    expect(next.flags.items.map((f) => f.value)).toEqual(["45%", "Tableau", "Initech"]);
  });

  it("replaces only the experience points", () => {
    const next = replaceSection("experience", current, fresh);
    expect(next.tailored.experience.map((r) => r.bullets)).toEqual([["New point"], ["Other point"]]);
    expect(next.tailored.summary).toBe(tailored.summary);
    expect(next.flags.items.map((f) => f.value)).toEqual(["12", "Globex", "Tableau", "7"]);
  });

  it("replaces only the cover letter", () => {
    const next = replaceSection("cover_letter", current, fresh);
    expect(next.coverLetter).toBe("New letter");
    expect(next.tailored).toEqual(tailored);
    expect(next.flags.items.at(-1)!.value).toBe("Hooli");
  });
});

describe("controls per status", () => {
  it("allows only the steps of appflow 9.1", () => {
    expect(reviewControls("ready_for_review", 2)).toMatchObject({
      canEdit: true,
      canApprove: false,
      canDownload: false,
    });
    expect(reviewControls("ready_for_review", 0).canApprove).toBe(true);
    expect(reviewControls("approved", 0)).toMatchObject({
      canEdit: false,
      canDownload: true,
      canOpenSite: true,
      canMarkApplied: true,
      canCancel: true,
    });
    expect(reviewControls("applied", 0)).toMatchObject({
      canMarkApplied: false,
      canCancel: false,
      canDownload: true,
    });
    expect(reviewControls("failed", 0)).toMatchObject({ canRetry: true, canCancel: false });
    expect(reviewControls("preparing", 0)).toMatchObject({ canCancel: true, canEdit: false });
  });

  it("parses the status filter and explains failures", () => {
    expect(parseStatusFilter("applied")).toBe("applied");
    expect(parseStatusFilter("drop table")).toBeNull();
    expect(parseStatusFilter(undefined)).toBeNull();
    expect(failureMessage("timeout")).toContain("too long");
    expect(failureMessage("something else")).toBe(failureMessage("internal"));
  });

  it("builds safe download names", () => {
    expect(downloadFileBase("Acme Labs", "Product Analyst")).toBe("Acme Labs - Product Analyst - ");
    expect(downloadFileBase("Café/../x", "")).toBe("Cafe..x - ");
    expect(downloadFileBase("", "")).toBe("");
  });
});
