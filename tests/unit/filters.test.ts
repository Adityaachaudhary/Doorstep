import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "@/lib/jobs/cursor";
import { mergePages, visibleUnder } from "@/lib/jobs/feed";
import { filtersToSearchParams, hasActiveFilters, parseJobFilters, toFeedQuery } from "@/lib/jobs/filters";
import { safeNextPath } from "@/lib/safe-redirect";

describe("parseJobFilters", () => {
  it("returns defaults for an empty query", () => {
    const f = parseJobFilters({});
    expect(f).toMatchObject({ category: "all", status: "active", sort: "relevance", posted: "any" });
    expect(f.workModes).toEqual([]);
    expect(hasActiveFilters(f)).toBe(false);
  });
  it("accepts valid values and drops invalid ones", () => {
    const f = parseJobFilters({
      category: "outreach",
      workMode: ["remote", "bogus", "remote"],
      jobType: "full_time,internship,nope",
      experience: "mid",
      posted: "7",
      status: "acted",
      sort: "newest",
    });
    expect(f.category).toBe("outreach");
    expect(f.workModes).toEqual(["remote"]);
    expect(f.jobTypes).toEqual(["full_time", "internship"]);
    expect(f.experience).toEqual(["mid"]);
    expect(f.posted).toBe("7");
    expect(f.status).toBe("acted");
    expect(f.sort).toBe("newest");
    expect(hasActiveFilters(f)).toBe(true);
  });
  it("reads repeated checkbox values from a GET form", () => {
    expect(parseJobFilters({ jobType: ["full_time", "contract"] }).jobTypes).toEqual([
      "full_time",
      "contract",
    ]);
  });
  it("falls back on bad input", () => {
    const f = parseJobFilters({ category: "x", posted: "9", status: "y", sort: "z" });
    expect(f).toMatchObject({ category: "all", posted: "any", status: "active", sort: "relevance" });
  });
  it("trims and limits text", () => {
    expect(parseJobFilters({ q: "  data  " }).q).toBe("data");
    expect(parseJobFilters({ q: "x".repeat(500) }).q.length).toBe(120);
  });
  it("splits comma-separated locations and drops repeats", () => {
    expect(parseJobFilters({ location: "Delhi, Pune ,,Delhi" }).locations).toEqual(["Delhi", "Pune"]);
  });
  it("a category alone is not a filter", () => {
    expect(hasActiveFilters(parseJobFilters({ category: "pending" }))).toBe(false);
  });
});

describe("filtersToSearchParams", () => {
  it("omits defaults and round-trips", () => {
    const original = parseJobFilters({
      category: "direct_apply",
      workMode: "remote",
      q: "sql",
      status: "saved",
    });
    const sp = filtersToSearchParams(original);
    expect(sp.get("category")).toBe("direct_apply");
    expect(sp.has("sort")).toBe(false);
    expect(parseJobFilters(Object.fromEntries(sp.entries()))).toEqual(original);
  });
});

describe("toFeedQuery", () => {
  it("maps filters to the job_feed arguments", () => {
    const f = parseJobFilters({ category: "outreach", posted: "3", company: "Acme", location: "Pune" });
    expect(toFeedQuery(f)).toEqual({
      q: null,
      category: "outreach",
      locations: ["Pune"],
      work_modes: [],
      job_types: [],
      experience: [],
      posted_days: 3,
      company: "Acme",
      status: "active",
      sort: "relevance",
      sponsor: false,
    });
    expect(toFeedQuery(parseJobFilters({})).category).toBeNull();
  });
});

describe("feed cursor", () => {
  const cursor = {
    score: "71.5",
    posted_at: "2026-12-01T10:00:00.123456+00:00",
    job_id: crypto.randomUUID(),
  };
  it("round-trips", () => {
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    expect(decodeCursor(encodeCursor({ ...cursor, posted_at: null }))).toEqual({
      ...cursor,
      posted_at: null,
    });
  });
  it("refuses anything it did not make", () => {
    expect(decodeCursor("not-base64-json")).toBeNull();
    expect(decodeCursor(encodeCursor({ ...cursor, score: "1; drop table" }))).toBeNull();
    expect(decodeCursor(encodeCursor({ ...cursor, job_id: "x" }))).toBeNull();
    expect(decodeCursor(encodeCursor({ ...cursor, posted_at: "yesterday" }))).toBeNull();
    expect(decodeCursor(undefined)).toBeNull();
    expect(decodeCursor("a".repeat(400))).toBeNull();
  });
});

describe("feed list helpers", () => {
  it("keeps hidden jobs out of every view except Hidden", () => {
    expect(visibleUnder("active", "hidden")).toBe(false);
    expect(visibleUnder("active", "saved")).toBe(true);
    expect(visibleUnder("saved", "new")).toBe(false);
    expect(visibleUnder("hidden", "hidden")).toBe(true);
    expect(visibleUnder("acted", "saved")).toBe(true);
  });
  it("merges pages without repeats, in order", () => {
    const row = (job_id: string) => ({ job_id });
    expect(mergePages([[row("a"), row("b")], [row("b"), row("c")], []]).map((r) => r.job_id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("safeNextPath", () => {
  it("allows relative paths", () => {
    expect(safeNextPath("/jobs?x=1")).toBe("/jobs?x=1");
  });
  it("blocks open redirects", () => {
    expect(safeNextPath("https://evil.example")).toBe("/dashboard");
    expect(safeNextPath("//evil.example")).toBe("/dashboard");
    expect(safeNextPath("/\\evil")).toBe("/dashboard");
    expect(safeNextPath(null)).toBe("/dashboard");
    expect(safeNextPath("/ok\r\nSet-Cookie: x")).toBe("/dashboard");
  });
});
