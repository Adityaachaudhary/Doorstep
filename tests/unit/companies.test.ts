import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  acceptBoard,
  boardNameCandidates,
  detectBoard,
  domainLabel,
  probeBoard,
  sameCompany,
} from "@/lib/companies/ats-detect";
import { parseYcHiring, YC_HIRING_URL } from "@/lib/companies/discovery";
import {
  type BoardToCheck,
  type ClaimedCandidate,
  importYcCandidates,
  refreshCompanyBoards,
  type RegistryStore,
} from "@/lib/companies/registry";
import { createSupabaseRegistryStore, loadBoardLists } from "@/lib/companies/registry-store";
import { buildSourceList } from "@/lib/jobs-sources/catalog";

/** Company registry and ATS detection (task T35). */

const FIX = join(process.cwd(), "tests", "fixtures", "job-sources");
const load = (name: string) => JSON.parse(readFileSync(join(FIX, name), "utf8")) as unknown;

type Answer = { status: number; body?: unknown } | Error;

/** Answers by URL pattern; unmatched URLs get 404, like a board that does not exist. */
function routedFetch(routes: Array<[RegExp, Answer]>) {
  const calls: string[] = [];
  const impl = vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    calls.push(u);
    const hit = routes.find(([re]) => re.test(u));
    const answer = hit ? hit[1] : { status: 404 };
    if (answer instanceof Error) throw answer;
    return new Response(answer.body === undefined ? "" : JSON.stringify(answer.body), {
      status: answer.status,
    });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const http = (impl: typeof fetch) => ({
  userAgent: "Doorstep/1.0 (test)",
  fetchImpl: impl,
  wait: async () => {},
});

describe("board names", () => {
  it("reads the label of a domain, including two-part suffixes", () => {
    expect(domainLabel("sarvam.ai")).toBe("sarvam");
    expect(domainLabel("www.razorpay.com")).toBe("razorpay");
    expect(domainLabel("careers.acme.co.in")).toBe("acme");
    expect(domainLabel("localhost")).toBeUndefined();
  });

  it("tries the domain label first, then the name, without duplicates", () => {
    expect(boardNameCandidates("Sarvam AI", "sarvam.ai")).toEqual(["sarvam"]);
    expect(boardNameCandidates("Drip Capital", "dripcapital.com")).toEqual(["dripcapital", "drip-capital"]);
    expect(boardNameCandidates("Acme Technologies Pvt Ltd", "acmetech.in")).toEqual(["acmetech", "acme"]);
  });

  it("matches company names loosely but not different companies", () => {
    expect(sameCompany("Razorpay Software Pvt Ltd", "Razorpay")).toBe(true);
    expect(sameCompany("Linear", "Linear Orbit Inc")).toBe(true);
    expect(sameCompany("Stripe", "Ramp")).toBe(false);
  });
});

describe("probing and accepting a board", () => {
  it("treats 404 as no board, and other failures as errors", async () => {
    const { impl } = routedFetch([[/greenhouse/, { status: 503 }]]);
    expect(await probeBoard("lever", "nope", http(impl))).toEqual({ ok: false, jobCount: 0 });
    await expect(probeBoard("greenhouse", "x", http(impl))).rejects.toThrow();
  });

  it("refuses board names that are not safe path segments", async () => {
    const { impl, calls } = routedFetch([]);
    expect(await probeBoard("ashby", "../admin", http(impl))).toEqual({ ok: false, jobCount: 0 });
    expect(calls).toHaveLength(0);
  });

  it("checks the name the ATS gives, or else needs the exact domain label", () => {
    const company = { name: "Razorpay", domain: "razorpay.com" };
    expect(acceptBoard({ ok: true, jobCount: 3, boardName: "Razorpay" }, "razorpay", company)).toBe(true);
    expect(acceptBoard({ ok: true, jobCount: 3, boardName: "Razor Blades Ltd" }, "razorpay", company)).toBe(
      false,
    );
    expect(acceptBoard({ ok: true, jobCount: 3 }, "razorpay", company)).toBe(true);
    expect(acceptBoard({ ok: true, jobCount: 3 }, "razor-pay", company)).toBe(false);
    expect(acceptBoard({ ok: true, jobCount: 0 }, "razorpay", company)).toBe(false);
  });

  it("finds a Lever board for a company and stops probing", async () => {
    const { impl, calls } = routedFetch([
      [/api\.lever\.co\/v0\/postings\/razorpay/, { status: 200, body: [{}, {}] }],
    ]);
    const board = await detectBoard({ name: "Razorpay", domain: "razorpay.com" }, http(impl));
    expect(board).toEqual({ ats: "lever", token: "razorpay", companyName: "Razorpay", jobCount: 2 });
    expect(calls).toHaveLength(2); // Greenhouse (404), then Lever.
  });

  it("does not take another company's Greenhouse board with the same name", async () => {
    const { impl } = routedFetch([
      [
        /boards-api\.greenhouse\.io\/v1\/boards\/drip/,
        { status: 200, body: { jobs: [{ company_name: "Drip Coffee" }] } },
      ],
    ]);
    expect(await detectBoard({ name: "Drip Capital", domain: "dripcapital.com" }, http(impl))).toBeNull();
  });

  it("throws only when every probe failed, so the company is retried", async () => {
    const { impl } = routedFetch([[/./, new TypeError("network")]]);
    await expect(detectBoard({ name: "Acme", domain: "acme.io" }, http(impl), 3)).rejects.toThrow();
  });
});

describe("YC discovery", () => {
  it("keeps hiring companies with a website, tagging India", () => {
    const list = parseYcHiring(load("yc-hiring.json"));
    expect(list.map((c) => c.domain)).toEqual(["razorpay.com", "dripcapital.com", "circuithub.com"]);
    expect(list[0]).toEqual({ domain: "razorpay.com", name: "Razorpay", origin: "yc", country: "IN" });
    expect(list[2]!.country).toBeUndefined();
    expect(parseYcHiring({ not: "a list" })).toEqual([]);
  });
});

function fakeStore(over: Partial<RegistryStore> = {}) {
  const recorded: Array<[string, string, unknown]> = [];
  const checks: Array<[string, boolean, number | null]> = [];
  const added: unknown[][] = [];
  const store: RegistryStore = {
    addCandidates: async (rows) => {
      added.push(rows);
      return rows.length;
    },
    collectEmployerCandidates: async () => 2,
    claimCandidates: async (): Promise<ClaimedCandidate[]> => [
      { domain: "razorpay.com", name: "Razorpay", country: "IN" },
      { domain: "nothing.io", name: "Nothing", country: null },
    ],
    recordCandidate: async (domain, status, board) => {
      recorded.push([domain, status, board]);
    },
    claimBoardsToCheck: async (): Promise<BoardToCheck[]> => [
      { id: "b1", ats: "ashby", token: "sarvam", portal: null, region: null },
      { id: "b2", ats: "greenhouse", token: "gone", portal: null, region: null },
      { id: "b3", ats: "keka", token: "hr", portal: "p", region: null },
    ],
    recordBoardCheck: async (id, ok, jobCount) => {
      checks.push([id, ok, jobCount]);
      return id === "b2" ? "paused" : "active";
    },
    ...over,
  };
  return { store, recorded, checks, added };
}

describe("registry refresh", () => {
  it("collects, detects and re-checks, counting each outcome", async () => {
    const { impl } = routedFetch([
      [/api\.lever\.co\/v0\/postings\/razorpay/, { status: 200, body: [{}] }],
      [/posting-api\/job-board\/sarvam/, { status: 200, body: { jobs: [{}, {}, { isListed: false }] } }],
    ]);
    const { store, recorded, checks } = fakeStore();
    const summary = await refreshCompanyBoards({ store, http: http(impl) });
    expect(summary).toMatchObject({
      candidatesAdded: 2,
      candidatesChecked: 2,
      boardsFound: 1,
      noBoard: 1,
      boardsChecked: 2,
      boardsPaused: 1,
      errors: [],
    });
    expect(recorded[0]).toEqual([
      "razorpay.com",
      "found",
      { ats: "lever", token: "razorpay", companyName: "Razorpay", jobCount: 1 },
    ]);
    expect(recorded[1]).toEqual(["nothing.io", "none", null]);
    // Keka boards cannot be probed by name and are skipped.
    expect(checks).toEqual([
      ["b1", true, 2],
      ["b2", false, null],
    ]);
  });

  it("keeps going when a step fails, and logs codes only", async () => {
    const { impl } = routedFetch([[/./, new TypeError("network")]]);
    const { store, recorded } = fakeStore({
      collectEmployerCandidates: async () => {
        throw Object.assign(new Error("boom"), { code: "42883" });
      },
    });
    const summary = await refreshCompanyBoards({
      store,
      http: http(impl),
      settings: { maxProbesPerCandidate: 2 },
    });
    expect(summary.errors[0]).toBe("collect: db_42883");
    expect(summary.candidateErrors).toBe(2);
    expect(recorded.map((r) => r[1])).toEqual(["error", "error"]);
    expect(JSON.stringify(summary)).not.toMatch(/razorpay|nothing\.io/);
  });

  it("imports YC companies in chunks", async () => {
    const { impl, calls } = routedFetch([[/yc-oss/, { status: 200, body: load("yc-hiring.json") }]]);
    const { store, added } = fakeStore();
    const summary = await importYcCandidates({ store, http: http(impl), chunkSize: 2 });
    expect(calls[0]).toBe(YC_HIRING_URL);
    expect(summary.candidatesAdded).toBe(3);
    expect(added.map((chunk) => chunk.length)).toEqual([2, 1]);
  });
});

describe("registry store and board lists", () => {
  it("calls the database functions and groups boards by ATS", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "list_company_boards") {
        return {
          data: [
            {
              ats: "ashby",
              token: "sarvam",
              company_name: "Sarvam AI",
              domain: "sarvam.ai",
              portal: null,
              region: null,
            },
            { ats: "lever", token: "x", company_name: "X", domain: null, portal: null, region: "eu" },
          ],
          error: null,
        };
      }
      if (fn === "record_board_check") return { data: "paused", error: null };
      return { data: 3, error: null };
    });
    const lists = await loadBoardLists({ rpc });
    expect(lists).toEqual({
      ashby: [{ token: "sarvam", company: "Sarvam AI", domain: "sarvam.ai" }],
      lever: [{ token: "x", company: "X", region: "eu" }],
    });
    const store = createSupabaseRegistryStore({ rpc });
    expect(await store.addCandidates([])).toBe(3);
    expect(await store.recordBoardCheck("b", false, null, 3)).toBe("paused");
    expect(rpc).toHaveBeenCalledWith("record_board_check", {
      p_id: "b",
      p_ok: false,
      p_job_count: null,
      p_pause_after: 3,
    });
  });

  it("surfaces only the Postgres code on errors", async () => {
    const store = createSupabaseRegistryStore({
      rpc: async () => ({ data: null, error: { code: "42501", message: "permission denied for acme.io" } }),
    });
    await expect(store.collectEmployerCandidates(1)).rejects.toThrow(
      "collect_employer_candidates failed (42501)",
    );
  });

  it("crawl sources use registry boards and fall back to the config lists", async () => {
    const { impl, calls } = routedFetch([]);
    const [ashby, lever] = buildSourceList(
      { JOB_SOURCES_ENABLED: "ashby,lever", ADZUNA_COUNTRY: "in" },
      http(impl),
      { boards: { ashby: [{ token: "only", company: "Only" }], lever: [] } },
    );
    await ashby!.crawl!({});
    await lever!.crawl!({});
    expect(calls[0]).toBe("https://api.ashbyhq.com/posting-api/job-board/only");
    // An empty registry list falls back to config/job-boards.ts, whose first Lever board is CRED.
    expect(calls[1]).toContain("/v0/postings/cred?");
  });
});
