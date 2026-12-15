// GENERATED from src/lib/companies/ats-detect.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { COMPANY_BOARDS } from "./constants.ts";
import { getJson, SourceHttpError, type SourceHttpOptions } from "./http.ts";
import { normalizeText } from "./text.ts";

/**
 * Automatic ATS detection (task T35). Given a company's name and website domain, tries the likely board
 * names on the public job-board endpoints of Greenhouse, Lever, Ashby, Workable and SmartRecruiters (the
 * same read-only endpoints the crawl sources use) and returns the first board that lists open jobs.
 * Keka cannot be detected this way (its portal id is only on the company's careers page).
 *
 * A board name can belong to another company with the same name, so a board is accepted only when the
 * name the ATS gives matches the company (Greenhouse, Workable, SmartRecruiters), or, where the ATS gives
 * no name (Lever, Ashby), only when the board name is exactly the label of the company's own domain.
 */

export type DetectableAts = "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters";
export const DETECTABLE_ATS: DetectableAts[] = [
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "smartrecruiters",
];

export interface ProbeResult {
  /** The board answered with a valid body. */
  ok: boolean;
  jobCount: number;
  /** The company name the ATS gives for the board, when it gives one. */
  boardName?: string;
}

export interface DetectedBoard {
  ats: DetectableAts;
  token: string;
  companyName: string;
  jobCount: number;
}

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/;

/** The registrable label of a domain: "sarvam.ai" gives "sarvam", "careers.acme.co.in" gives "acme". */
export function domainLabel(domain: string): string | undefined {
  const parts = domain
    .toLowerCase()
    .replace(/^www\./, "")
    .split(".")
    .filter(Boolean);
  if (parts.length < 2) return undefined;
  // Second-level public suffixes such as co.in, co.uk, com.au.
  const sld = parts.length >= 3 && /^(co|com|net|org|ac|gov)$/.test(parts[parts.length - 2]!);
  return parts[parts.length - (sld ? 3 : 2)];
}

/** Board names to try, most likely first: the domain label, then the name squashed and hyphenated. */
export function boardNameCandidates(name: string, domain: string): string[] {
  const words = normalizeText(name)
    .replace(
      /\b(inc|llc|ltd|limited|pvt|private|corp|corporation|technologies|technology|labs|ai|hq)\b/g,
      " ",
    )
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const list = [domainLabel(domain), words.join(""), words.join("-")];
  return [...new Set(list.filter((t): t is string => Boolean(t) && TOKEN.test(t!)))].slice(0, 3);
}

/** Do two company names refer to the same company? Compares the names without suffixes and spacing. */
export function sameCompany(a: string, b: string): boolean {
  const squash = (s: string) =>
    normalizeText(s)
      .replace(/\b(inc|llc|ltd|limited|pvt|private|corp|corporation|gmbh|the)\b/g, "")
      .replace(/[^a-z0-9]/g, "");
  const x = squash(a);
  const y = squash(b);
  return x.length > 1 && y.length > 1 && (x === y || x.startsWith(y) || y.startsWith(x));
}

function boardUrl(ats: DetectableAts, token: string, region?: string | null): string {
  const t = encodeURIComponent(token);
  switch (ats) {
    case "greenhouse":
      return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs`;
    case "lever":
      return `https://${region === "eu" ? "api.eu.lever.co" : "api.lever.co"}/v0/postings/${t}?mode=json&limit=100`;
    case "ashby":
      return `https://api.ashbyhq.com/posting-api/job-board/${t}`;
    case "workable":
      return `https://apply.workable.com/api/v1/widget/accounts/${t}`;
    case "smartrecruiters":
      return `https://api.smartrecruiters.com/v1/companies/${t}/postings?limit=1`;
  }
}

const jobsList = z.object({ jobs: z.array(z.unknown()), name: z.string().nullish() }).passthrough();

/**
 * Asks one ATS whether a board exists and how many jobs it lists. A 404 means "no such board" and is not
 * an error; other failures throw so the caller can try the candidate again later.
 */
export async function probeBoard(
  ats: DetectableAts,
  token: string,
  http: SourceHttpOptions,
  region?: string | null,
): Promise<ProbeResult> {
  if (!TOKEN.test(token)) return { ok: false, jobCount: 0 };
  let body: unknown;
  try {
    body = await getJson(`detect-${ats}`, boardUrl(ats, token, region), { ...http, maxTries: 1 });
  } catch (error) {
    if (error instanceof SourceHttpError && (error.status === 404 || error.status === 400)) {
      return { ok: false, jobCount: 0 };
    }
    throw error;
  }
  switch (ats) {
    case "greenhouse": {
      const parsed = jobsList.safeParse(body);
      if (!parsed.success) return { ok: false, jobCount: 0 };
      const jobs = parsed.data.jobs as Array<{ company_name?: unknown }>;
      const name = jobs.map((j) => j.company_name).find((n): n is string => typeof n === "string");
      return { ok: true, jobCount: jobs.length, boardName: name };
    }
    case "lever": {
      const parsed = z.array(z.unknown()).safeParse(body);
      return parsed.success ? { ok: true, jobCount: parsed.data.length } : { ok: false, jobCount: 0 };
    }
    case "ashby": {
      const parsed = jobsList.safeParse(body);
      if (!parsed.success) return { ok: false, jobCount: 0 };
      const listed = (parsed.data.jobs as Array<{ isListed?: unknown }>).filter((j) => j.isListed !== false);
      return { ok: true, jobCount: listed.length };
    }
    case "workable": {
      const parsed = jobsList.safeParse(body);
      if (!parsed.success) return { ok: false, jobCount: 0 };
      const name = (parsed.data as { name?: unknown }).name;
      return {
        ok: true,
        jobCount: parsed.data.jobs.length,
        boardName: typeof name === "string" ? name : undefined,
      };
    }
    case "smartrecruiters": {
      const parsed = z
        .object({
          totalFound: z.number().nullish(),
          content: z.array(
            z.object({ company: z.object({ name: z.string().nullish() }).nullish() }).passthrough(),
          ),
        })
        .safeParse(body);
      if (!parsed.success) return { ok: false, jobCount: 0 };
      return {
        ok: true,
        jobCount: parsed.data.totalFound ?? parsed.data.content.length,
        boardName: parsed.data.content[0]?.company?.name ?? undefined,
      };
    }
  }
}

/** Is this probe answer good enough to record the board for this company? */
export function acceptBoard(
  probe: ProbeResult,
  token: string,
  company: { name: string; domain: string },
): boolean {
  if (!probe.ok || probe.jobCount < 1) return false;
  if (probe.boardName) return sameCompany(probe.boardName, company.name);
  return token.toLowerCase() === domainLabel(company.domain);
}

/**
 * Finds the company's board, or null when none answers with jobs. Throws only when every probe failed
 * for a reason other than "not found" (the candidate is then retried later).
 */
export async function detectBoard(
  company: { name: string; domain: string },
  http: SourceHttpOptions,
  maxProbes: number = COMPANY_BOARDS.maxProbesPerCandidate,
): Promise<DetectedBoard | null> {
  let probes = 0;
  let failures = 0;
  let lastError: unknown;
  for (const token of boardNameCandidates(company.name, company.domain)) {
    for (const ats of DETECTABLE_ATS) {
      if (probes >= maxProbes) break;
      probes += 1;
      try {
        const probe = await probeBoard(ats, token, http);
        if (acceptBoard(probe, token, company)) {
          return { ats, token, companyName: company.name, jobCount: probe.jobCount };
        }
      } catch (error) {
        failures += 1;
        lastError = error;
      }
    }
  }
  if (probes > 0 && failures === probes) throw lastError;
  return null;
}
