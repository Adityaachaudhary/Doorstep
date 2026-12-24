/**
 * The "Has sponsored before (public records)" badge and filter (task T43, D-070). The records are matched to
 * companies by name, which misses some companies and can match a different one with the same name, so the
 * wording never says or suggests that a job offers sponsorship.
 */

export const SPONSOR_COUNTRIES = { US: "United States", GB: "United Kingdom" } as const;
export type SponsorCountry = keyof typeof SPONSOR_COUNTRIES;
export const SPONSOR_COUNTRY_CODES = Object.keys(SPONSOR_COUNTRIES) as SponsorCountry[];

export const SPONSOR_BADGE = "Has sponsored before (public records)";

export const SPONSOR_HINT =
  "This company's name appears in public visa sponsorship records (US H-1B filings or the UK register of licensed sponsors) from the last 3 years. It does not mean this job offers sponsorship, and the match is by name only. Ask the employer.";

/** Same rule as has_sponsored_for (migration 0034): the job's country, or any country when it has none. */
export function hasSponsoredFor(
  sponsoredIn: readonly string[] | null | undefined,
  country: string | null,
): boolean {
  if (!sponsoredIn?.length) return false;
  return country === null || sponsoredIn.includes(country.toUpperCase());
}
