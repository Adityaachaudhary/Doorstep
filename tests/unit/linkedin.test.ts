import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emptyProfile, structuredProfileSchema } from "@/lib/ai/schemas/profile";
import { detectLinkedInFileType } from "@/lib/documents/file-type";
import { AppError } from "@/lib/errors";
import { parseCsv } from "@/lib/linkedin/csv";
import { disabledLinkedInProvider } from "@/lib/linkedin/disabled";
import { EXPORT_MESSAGES, LinkedInExportError, parseLinkedInExport } from "@/lib/linkedin/export";
import type { LinkedInProfileProvider } from "@/lib/linkedin/types";
import { mergeProfiles, toProfileChoices, unresolvedConflicts } from "@/lib/matching/merge";
import { buildSearchProfile, findProfileConflicts, type Preferences } from "@/lib/matching/search-profile";

vi.mock("@/config/env", () => ({ getServerEnv: () => ({ LINKEDIN_PROFILE_FETCH: "disabled" }) }));
const { fetchOwnLinkedInProfile, getLinkedInProvider } = await import("@/lib/linkedin");

const FIXTURES = join(process.cwd(), "tests", "fixtures");
const fixture = (...parts: string[]) => new Uint8Array(readFileSync(join(FIXTURES, ...parts)));

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, commas and line breaks inside quotes, and a byte order mark", () => {
    const bom = String.fromCharCode(0xfeff);
    expect(parseCsv(`${bom}a,b\r\n"x, y","say ""hi""\nthere"\n`)).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
    ]);
  });
});

describe("detectLinkedInFileType", () => {
  it("recognises PDF, ZIP and CSV by content and rejects a Word file", () => {
    expect(detectLinkedInFileType(fixture("linkedin", "profile.pdf"))).toBe("pdf");
    expect(detectLinkedInFileType(fixture("linkedin", "export-deflate.zip"))).toBe("zip");
    expect(detectLinkedInFileType(fixture("linkedin", "Positions.csv"))).toBe("csv");
    expect(detectLinkedInFileType(fixture("resumes", "marketing-paragraphs.docx"))).toBeNull();
    expect(detectLinkedInFileType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]))).toBeNull();
  });
});

describe("parseLinkedInExport", () => {
  it("reads the profile files from a compressed export, without AI", async () => {
    const { profile, text } = await parseLinkedInExport(fixture("linkedin", "export-deflate.zip"), "zip");
    expect(profile.contact.name).toBe("Priya Raman");
    expect(profile.contact.email).toBe("priya.raman@example.com");
    expect(profile.contact.location).toBe("Bengaluru, Karnataka, India");
    expect(profile.contact.links).toEqual(["https://priya.example.com", "https://github.com/priya-example"]);
    expect(profile.summary).toContain('"tidy" dashboards');
    expect(profile.experience.map((e) => [e.company, e.title, e.end])).toEqual([
      ["Northwind Retail", "Senior Data Analyst", "Present"],
      ["Contoso Logistics", "Data Analyst", "Dec 2021"],
    ]);
    expect(profile.experience[0]?.bullets).toEqual([
      "Built a weekly sales forecast.",
      "Led a Power BI migration.",
    ]);
    expect(profile.education[0]?.institution).toBe("Anna University");
    expect(profile.skills).toEqual(["SQL", "Python", "Power BI"]);
    expect(profile.projects[0]?.link).toBe("https://priya.example.com/forecast");
    expect(profile.certifications).toEqual(["Google Data Analytics Certificate, Google"]);
    expect(text).toContain("Senior Data Analyst");
  });

  it("never reads address, birth date, phone numbers, connections or messages", async () => {
    const { profile, text } = await parseLinkedInExport(fixture("linkedin", "export-deflate.zip"), "zip");
    const everything = JSON.stringify(profile) + text;
    for (const secret of ["Secret Street", "1995", "98765", "secret.connection", "SECRET MESSAGE"]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("reads an uncompressed (stored) archive", async () => {
    const { profile } = await parseLinkedInExport(fixture("linkedin", "export-stored.zip"), "zip");
    expect(profile.experience).toHaveLength(2);
    expect(profile.skills).toContain("SQL");
  });

  it("reads a single CSV file from the export", async () => {
    const { profile } = await parseLinkedInExport(fixture("linkedin", "Positions.csv"), "csv");
    expect(profile.experience[1]?.company).toBe("Contoso Logistics");
  });

  it("explains a damaged archive and an archive that is not an export", async () => {
    await expect(parseLinkedInExport(fixture("linkedin", "export-damaged.zip"), "zip")).rejects.toThrow(
      EXPORT_MESSAGES.damaged,
    );
    const notExport = await parseLinkedInExport(fixture("linkedin", "not-an-export.zip"), "zip").catch(
      (e) => e,
    );
    expect(notExport).toBeInstanceOf(LinkedInExportError);
    expect((notExport as Error).message).toBe(EXPORT_MESSAGES.notExport);
  });
});

describe("LinkedIn provider gate", () => {
  const fake = (): LinkedInProfileProvider & { calls: string[] } => {
    const calls: string[] = [];
    return {
      id: "fake",
      calls,
      async fetchProfile(url) {
        calls.push(url);
        return { text: "Priya Raman, Data Analyst", source: "fake" };
      },
    };
  };

  it("is disabled by default and when no approved implementation exists", () => {
    expect(getLinkedInProvider("disabled").id).toBe("disabled");
    expect(getLinkedInProvider("provider", {}).id).toBe("disabled");
    expect(getLinkedInProvider("worker", {}).id).toBe("disabled");
    // Even with an implementation registered, "disabled" wins.
    expect(getLinkedInProvider("disabled", { provider: fake() }).id).toBe("disabled");
    expect(getLinkedInProvider("provider", { provider: fake() }).id).toBe("fake");
  });

  it("the disabled provider explains and points to the other options", async () => {
    const error = await disabledLinkedInProvider
      .fetchProfile("https://www.linkedin.com/in/x")
      .catch((e) => e);
    expect((error as AppError).code).toBe("FEATURE_DISABLED");
    expect((error as AppError).message).toMatch(/not available right now/);
  });

  it("passes only the canonical form of the URL the user entered", async () => {
    const provider = fake();
    const result = await fetchOwnLinkedInProfile(provider, " https://in.linkedin.com/in/priya-raman/ ");
    expect(provider.calls).toEqual(["https://www.linkedin.com/in/priya-raman"]);
    expect(result.url).toBe("https://www.linkedin.com/in/priya-raman");
  });

  it("refuses anything that is not a LinkedIn profile link, without calling the provider", async () => {
    const provider = fake();
    for (const url of [
      "https://evil.example/in/priya",
      "http://www.linkedin.com/in/priya",
      "https://www.linkedin.com/company/acme",
      "https://linkedin.com.evil.example/in/priya",
      "not a url",
    ]) {
      await expect(fetchOwnLinkedInProfile(provider, url)).rejects.toMatchObject({ code: "VALIDATION" });
    }
    expect(provider.calls).toEqual([]);
  });
});

const resume = structuredProfileSchema.parse({
  contact: { name: "Priya Raman", location: "Bengaluru", email: "priya@example.com" },
  headline: "Data Analyst",
  experience: [{ company: "Northwind Retail", title: "Senior Data Analyst", start: "2022" }],
  education: [{ institution: "Anna University", degree: "B.Tech" }],
  skills: ["SQL", "Python"],
});
const linkedin = structuredProfileSchema.parse({
  contact: { name: "Priya Raman", location: "Pune", links: ["https://priya.example.com"] },
  headline: "Analytics Lead",
  experience: [
    { company: "Northwind Retail", title: "Analytics Lead", start: "2024" },
    { company: "Contoso Logistics", title: "Data Analyst", start: "2019" },
  ],
  education: [{ institution: "Anna University", degree: "B.Tech" }],
  skills: ["python", "Power BI"],
});
const prefs: Preferences = {
  targetRoles: ["Product Analyst"],
  targetLocations: ["Remote"],
  workModes: [],
  jobTypes: [],
  experienceLevel: null,
};

describe("mergeProfiles", () => {
  it("uses the resume by default and adds what LinkedIn has extra", () => {
    const merged = mergeProfiles(resume, linkedin)!;
    expect(merged.contact.location).toBe("Bengaluru");
    expect(merged.experience.map((e) => e.title)).toEqual([
      "Senior Data Analyst",
      "Analytics Lead",
      "Data Analyst",
    ]);
    expect(merged.education).toHaveLength(1);
    expect(merged.skills).toEqual(["SQL", "Python", "Power BI"]);
    expect(merged.contact.links).toEqual(["https://priya.example.com"]);
  });

  it("follows the user's choices", () => {
    const merged = mergeProfiles(resume, linkedin, { current_title: "linkedin", location: "linkedin" })!;
    expect(merged.contact.location).toBe("Pune");
    expect(merged.experience[0]?.title).toBe("Analytics Lead");
    expect(merged.headline).toBe("Analytics Lead");
    expect(merged.contact.email).toBe("priya@example.com");
  });

  it("works with only one source", () => {
    expect(mergeProfiles(null, linkedin)?.experience).toHaveLength(2);
    expect(mergeProfiles(resume, null)?.experience).toHaveLength(1);
    expect(mergeProfiles(null, null)).toBeNull();
  });
});

describe("conflicts and choices", () => {
  it("lists conflicts until each is answered", () => {
    const conflicts = findProfileConflicts(resume, linkedin);
    expect(conflicts.map((c) => c.field).sort()).toEqual(["current_title", "location"]);
    expect(unresolvedConflicts(conflicts, { location: "resume" }).map((c) => c.field)).toEqual([
      "current_title",
    ]);
    expect(unresolvedConflicts(conflicts, { location: "resume", current_title: "linkedin" })).toEqual([]);
  });

  it("ignores unexpected stored choices", () => {
    expect(toProfileChoices({ location: "linkedin" })).toEqual({ location: "linkedin" });
    expect(toProfileChoices({ location: "somewhere" })).toEqual({});
    expect(toProfileChoices("junk")).toEqual({});
  });
});

describe("search profile from the merged profile", () => {
  const now = new Date("2026-06-01");

  it("changes when the user's choice, preferences, resume or LinkedIn data change", () => {
    const base = buildSearchProfile({ preferences: prefs, profile: mergeProfiles(resume, linkedin), now });
    expect(base.titles.slice(0, 2)).toEqual(["Product Analyst", "Senior Data Analyst"]);

    const chosen = buildSearchProfile({
      preferences: prefs,
      profile: mergeProfiles(resume, linkedin, { current_title: "linkedin" }),
      now,
    });
    expect(chosen.titles[1]).toBe("Analytics Lead");

    const newPrefs = buildSearchProfile({
      preferences: { ...prefs, targetLocations: ["Remote", "Bengaluru"] },
      profile: mergeProfiles(resume, linkedin),
      now,
    });
    expect(newPrefs.locations).toEqual(["Remote", "Bengaluru"]);

    const withoutLinkedin = buildSearchProfile({
      preferences: prefs,
      profile: mergeProfiles(resume, null),
      now,
    });
    expect(withoutLinkedin.skills).not.toContain("Power BI");
    expect(base.skills).toContain("Power BI");
  });

  it("estimates seniority from the earliest role across both sources", () => {
    const p = buildSearchProfile({ preferences: prefs, profile: mergeProfiles(resume, linkedin), now });
    expect(p.seniority).toBe("senior");
    expect(buildSearchProfile({ preferences: prefs, profile: emptyProfile(), now }).seniority).toBeNull();
  });
});
