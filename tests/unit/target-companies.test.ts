import { describe, expect, it } from "vitest";
import { boardFromUrl, nameFromDomain, parseTargetEntry, parseTargetList } from "@/lib/companies/target";

describe("pasted target companies (T40)", () => {
  it("reads names, domains and links", () => {
    expect(parseTargetEntry("Razorpay")).toEqual({ input: "Razorpay", name: "Razorpay" });
    expect(parseTargetEntry("razorpay.com")).toEqual({
      input: "razorpay.com",
      domain: "razorpay.com",
      name: "Razorpay",
    });
    expect(parseTargetEntry("https://www.Acme-Labs.io/about")).toMatchObject({
      domain: "acme-labs.io",
      name: "Acme Labs",
    });
    expect(parseTargetEntry("https://careers.acme.com/jobs/12")).toMatchObject({ domain: "acme.com" });
    expect(parseTargetEntry("jobs.acme.co.in")).toMatchObject({ domain: "acme.co.in" });
    expect(parseTargetEntry("- 3M")).toEqual({ input: "3M", name: "3M" });
    expect(parseTargetEntry("1. Zepto")).toEqual({ input: "Zepto", name: "Zepto" });
  });

  it("reads ATS careers links as boards", () => {
    expect(parseTargetEntry("https://jobs.lever.co/acme/1234")).toEqual({
      input: "https://jobs.lever.co/acme/1234",
      board: { ats: "lever", token: "acme" },
      name: "acme",
    });
    expect(boardFromUrl(new URL("https://boards.greenhouse.io/embed/job_board?for=groww"))).toEqual({
      ats: "greenhouse",
      token: "groww",
    });
    expect(boardFromUrl(new URL("https://job-boards.greenhouse.io/groww"))).toEqual({
      ats: "greenhouse",
      token: "groww",
    });
    expect(boardFromUrl(new URL("https://jobs.ashbyhq.com/ramp"))).toEqual({ ats: "ashby", token: "ramp" });
    expect(boardFromUrl(new URL("https://apply.workable.com/huggingface/"))).toEqual({
      ats: "workable",
      token: "huggingface",
    });
    expect(boardFromUrl(new URL("https://careers.smartrecruiters.com/Visa"))).toEqual({
      ats: "smartrecruiters",
      token: "Visa",
    });
    expect(boardFromUrl(new URL("https://acme.com/careers"))).toBeNull();
  });

  it("refuses what is not a company", () => {
    expect(parseTargetEntry("")).toBeNull();
    expect(parseTargetEntry("<script>")).toBeNull();
    expect(parseTargetEntry("mailto:someone@acme.com")).toBeNull();
    expect(parseTargetEntry("x".repeat(301))).toBeNull();
  });

  it("splits a list, drops repeats and stops at the per-paste maximum", () => {
    const list = parseTargetList(
      "razorpay.com\nRazorpay.com, https://razorpay.com/jobs; Zepto\n\n<bad>\nCred",
      2,
    );
    expect(list.entries.map((e) => e.domain ?? e.name)).toEqual(["razorpay.com", "Zepto"]);
    expect(list.invalid).toEqual(["<bad>"]);
    expect(list.skipped).toBe(1);
  });

  it("makes readable names from domains", () => {
    expect(nameFromDomain("open_ai-labs.com")).toBe("Open Ai Labs");
  });
});
