import { describe, expect, it } from "vitest";
import {
  escapeLike,
  filtersToSearchParams,
  pageRange,
  parseJobFilters,
  postedSince,
} from "@/lib/jobs/filters";
import { safeNextPath } from "@/lib/safe-redirect";

describe("parseJobFilters", () => {
  it("returns defaults for an empty query", () => {
    const f = parseJobFilters({});
    expect(f).toMatchObject({ category: "all", status: "active", sort: "relevance", posted: "any", page: 1 });
    expect(f.workModes).toEqual([]);
  });
  it("accepts valid values and drops invalid ones", () => {
    const f = parseJobFilters({
      category: "outreach",
      workMode: ["remote", "bogus"],
      jobType: "full_time,internship,nope",
      experience: "mid",
      posted: "7",
      status: "saved",
      sort: "newest",
      page: "3",
    });
    expect(f.category).toBe("outreach");
    expect(f.workModes).toEqual(["remote"]);
    expect(f.jobTypes).toEqual(["full_time", "internship"]);
    expect(f.experience).toEqual(["mid"]);
    expect(f.posted).toBe("7");
    expect(f.status).toBe("saved");
    expect(f.sort).toBe("newest");
    expect(f.page).toBe(3);
  });
  it("falls back on bad input", () => {
    const f = parseJobFilters({ category: "x", posted: "9", status: "y", sort: "z", page: "-4" });
    expect(f).toMatchObject({ category: "all", posted: "any", status: "active", sort: "relevance", page: 1 });
  });
  it("trims and limits text", () => {
    expect(parseJobFilters({ q: "  data  " }).q).toBe("data");
    expect(parseJobFilters({ q: "x".repeat(500) }).q.length).toBe(120);
  });
  it("splits comma-separated locations", () => {
    expect(parseJobFilters({ location: "Delhi, Pune ,," }).locations).toEqual(["Delhi", "Pune"]);
  });
});

describe("filtersToSearchParams", () => {
  it("omits defaults and round-trips", () => {
    const original = parseJobFilters({ category: "direct_apply", workMode: "remote", q: "sql", page: "2" });
    const sp = filtersToSearchParams(original);
    expect(sp.get("category")).toBe("direct_apply");
    expect(sp.has("sort")).toBe(false);
    expect(parseJobFilters(Object.fromEntries(sp.entries()))).toEqual(original);
  });
});

describe("helpers", () => {
  it("computes page ranges", () => {
    expect(pageRange(1)).toEqual({ from: 0, to: 24 });
    expect(pageRange(3)).toEqual({ from: 50, to: 74 });
  });
  it("computes the posted-since date", () => {
    const now = new Date("2026-06-10T00:00:00Z");
    expect(postedSince("any", now)).toBeNull();
    expect(postedSince("7", now)?.toISOString()).toBe("2026-06-03T00:00:00.000Z");
  });
  it("escapes characters that are special in filters", () => {
    expect(escapeLike("a%b_c,d(e)")).toBe("a\\%b\\_c\\,d\\(e\\)");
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
