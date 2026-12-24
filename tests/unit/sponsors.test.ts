import { describe, expect, it } from "vitest";
import { parseJobFilters, filtersToSearchParams, hasActiveFilters, toFeedQuery } from "@/lib/jobs/filters";
import { SPONSOR_BADGE, SPONSOR_HINT, hasSponsoredFor } from "@/lib/sponsors/badge";
import { CsvReader, SponsorCollector, detectSource } from "@/lib/sponsors/import";
import { preferencesSchema } from "@/lib/validation/preferences";

/** T43: visa sponsorship records. */

function readAll(text: string, chunk = 7): string[][] {
  const reader = new CsvReader();
  const rows: string[][] = [];
  for (let i = 0; i < text.length; i += chunk) rows.push(...reader.push(text.slice(i, i + chunk)));
  rows.push(...reader.end());
  return rows;
}

function collect(csv: string, today = "2026-12-24") {
  const [header, ...records] = readAll(csv);
  const source = detectSource(header!);
  if (!source) throw new Error("unknown");
  const collector = new SponsorCollector(source, header!, today);
  for (const r of records) collector.add(r);
  return { source, rows: collector.result(), skipped: collector.skipped };
}

describe("CSV reader", () => {
  it("reads quotes, doubled quotes, commas and CRLF across chunk borders", () => {
    const rows = readAll('\uFEFFa,b,c\r\n"x, y","say ""hi""",3\r\n"multi\nline",,\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "3"],
      ["multi\nline", "", ""],
    ]);
    expect(readAll("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("sponsor files", () => {
  it("keeps UK employers on worker routes only", () => {
    const csv = [
      '"Organisation Name","Town/City","County","Type & Rating","Route"',
      '"Acme Labs Ltd","London","","Worker (A rating)","Skilled Worker"',
      '"Acme Labs Ltd","London","","Worker (A rating)","Global Business Mobility: Senior or Specialist Worker"',
      '"Farm Co","Kent","","Temporary Worker (A rating)","Seasonal Worker"',
      '"Scale Co","Leeds","","Worker (A rating)","Scale-up"',
    ].join("\r\n");
    const { source, rows, skipped } = collect(csv);
    expect(source).toBe("uk_register");
    expect(rows).toEqual([
      { name: "Acme Labs Ltd", filings: 2, last_seen: "2026-12-24" },
      { name: "Scale Co", filings: 1, last_seen: "2026-12-24" },
    ]);
    expect(skipped).toBe(1);
  });

  it("keeps certified H-1B filings from the DOL data with the newest decision date", () => {
    const csv = [
      "CASE_NUMBER,CASE_STATUS,RECEIVED_DATE,DECISION_DATE,VISA_CLASS,EMPLOYER_NAME,EMPLOYER_ADDRESS1",
      "I-1,Certified,2025-01-02,2025-01-09,H-1B,GOOGLE LLC,1600 Amphitheatre",
      "I-2,Certified,2025-03-02,3/9/2025,H-1B,Google LLC,1600 Amphitheatre",
      "I-3,Denied,2025-03-02,2025-03-09,H-1B,Bad Co,1 Road",
      "I-4,Certified,2025-03-02,2025-03-09,E-3 Australian,Aussie Co,1 Road",
      "I-5,Certified - Withdrawn,2025-03-02,2025-03-09,H-1B,Withdrawn Co,1 Road",
      "I-6,Certified,2025-03-02,,H-1B,No Date Co,1 Road",
    ].join("\n");
    const { source, rows, skipped } = collect(csv);
    expect(source).toBe("us_dol_lca");
    expect(rows).toEqual([{ name: "GOOGLE LLC", filings: 2, last_seen: "2025-03-09" }]);
    expect(skipped).toBe(4);
    expect(JSON.stringify(rows)).not.toContain("Amphitheatre");
  });

  it("counts approvals from the USCIS hub and dates them by fiscal year", () => {
    const csv = [
      "Line by line,Fiscal Year,Employer (Petitioner) Name,Tax ID,Petitioner City,Initial Approval,Initial Denial,Continuing Approval,Continuing Denial",
      '1,2024,INFOSYS LIMITED,1234,Richardson,"1,200",10,300,5',
      "2,2024,Tiny Co,5678,Austin,0,1,0,0",
    ].join("\n");
    const { source, rows } = collect(csv);
    expect(source).toBe("us_uscis_hub");
    expect(rows).toEqual([{ name: "INFOSYS LIMITED", filings: 1500, last_seen: "2024-09-30" }]);
  });

  it("refuses a file it does not know", () => {
    expect(detectSource(["name", "city"])).toBeNull();
    expect(() => new SponsorCollector("uk_register", ["Organisation Name"])).toThrow(/route/);
  });
});

describe("badge and filter", () => {
  it("shows the badge only for the job's country, or any country when the job has none", () => {
    expect(hasSponsoredFor(["US"], "US")).toBe(true);
    expect(hasSponsoredFor(["US"], "gb")).toBe(false);
    expect(hasSponsoredFor(["GB", "US"], "GB")).toBe(true);
    expect(hasSponsoredFor(["US"], null)).toBe(true);
    expect(hasSponsoredFor([], null)).toBe(false);
    expect(hasSponsoredFor(null, "US")).toBe(false);
  });

  it("never promises sponsorship", () => {
    expect(SPONSOR_BADGE).toBe("Has sponsored before (public records)");
    expect(SPONSOR_HINT).toContain("does not mean this job offers sponsorship");
    expect(`${SPONSOR_BADGE} ${SPONSOR_HINT}`).not.toMatch(/will sponsor|offers visa|guarantee/i);
  });

  it("round-trips the feed filter", () => {
    const filters = parseJobFilters({ sponsor: "1" });
    expect(filters.sponsor).toBe(true);
    expect(hasActiveFilters(filters)).toBe(true);
    expect(filtersToSearchParams(filters).get("sponsor")).toBe("1");
    expect(toFeedQuery(filters).sponsor).toBe(true);
    expect(parseJobFilters({ sponsor: "yes" }).sponsor).toBe(false);
  });

  it("accepts the structured sponsorship choice", () => {
    const base = {
      targetRoles: ["Analyst"],
      targetLocations: ["Remote"],
      workModes: [],
      jobTypes: [],
      experienceLevel: "entry",
      workAuthorization: "",
    };
    expect(preferencesSchema.parse({ ...base, needsSponsorship: ["US", "GB"] }).needsSponsorship).toEqual([
      "US",
      "GB",
    ]);
    expect(preferencesSchema.parse(base).needsSponsorship).toBeUndefined();
    expect(preferencesSchema.safeParse({ ...base, needsSponsorship: ["IN"] }).success).toBe(false);
  });
});
