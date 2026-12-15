// GENERATED from src/lib/companies/discovery.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { z } from "npm:zod@4.6.7";
import { domainOf } from "./normalize.ts";

/**
 * Candidate companies for the registry (task T35). The YC directory comes from yc-oss
 * (https://yc-oss.github.io/api/companies/hiring.json, a public daily copy of YC's own directory): YC
 * companies marked as hiring, with their website. Employers seen in aggregator jobs are added in the
 * database (`collect_employer_candidates`).
 */

export const YC_HIRING_URL = "https://yc-oss.github.io/api/companies/hiring.json";

export interface CandidateCompany {
  domain: string;
  name: string;
  origin: string;
  country?: string;
}

const ycSchema = z.object({
  name: z.string().min(1),
  website: z.string().nullish(),
  isHiring: z.boolean().nullish(),
  status: z.string().nullish(),
  regions: z.array(z.string()).nullish(),
  all_locations: z.string().nullish(),
});

/** India and the United States are the markets Doorstep users ask about most; others stay open. */
function ycCountry(regions: string[], locations: string): string | undefined {
  if (regions.includes("India") || /\bIndia\b/.test(locations)) return "IN";
  if (regions.includes("United States of America") && !regions.includes("India")) return "US";
  return undefined;
}

export function parseYcHiring(body: unknown): CandidateCompany[] {
  const list = z.array(z.unknown()).safeParse(body);
  if (!list.success) return [];
  const out = new Map<string, CandidateCompany>();
  for (const raw of list.data) {
    const parsed = ycSchema.safeParse(raw);
    if (!parsed.success) continue;
    const c = parsed.data;
    if (c.isHiring === false || (c.status && !/^(active|public)$/i.test(c.status))) continue;
    const domain = domainOf(c.website);
    if (!domain || out.has(domain)) continue;
    out.set(domain, {
      domain,
      name: c.name.trim().slice(0, 200),
      origin: "yc",
      country: ycCountry(c.regions ?? [], c.all_locations ?? ""),
    });
  }
  return [...out.values()];
}
