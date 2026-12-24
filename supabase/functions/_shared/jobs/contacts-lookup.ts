// GENERATED from src/lib/contacts/lookup.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { CONTACTS } from "./constants.ts";
import { withTimeout } from "./retry.ts";
import { cleanContacts } from "./contacts-clean.ts";
import type { EmailFinder, FoundContact } from "./contacts-types.ts";

/**
 * One `lookup-contacts` call (task T15, Architecture.md 5.5). Housekeeping first (refresh lookups older than
 * the TTL, route jobs whose answer is known, move jobs pending too long to Apply directly), then look up a
 * few companies within the global daily cap. Each company is isolated: a provider failure marks only that
 * company 'error' (tried again later; its jobs stay pending until the timeout). Runtime-neutral, so the same
 * code runs in Node tests and in the Deno Edge Function.
 */

export interface ClaimedCompany {
  id: string;
  name: string;
  domain: string;
  roleHints: string[];
}

export interface SavedLookup {
  stored: number;
  valid: number;
  status: "found" | "not_found";
}

export interface ContactLookupStore {
  refreshStale(ttlDays: number): Promise<number>;
  applyKnownRoutes(): Promise<number>;
  expirePending(maxHours: number): Promise<number>;
  claim(batch: number, dailyCap: number, retryMinutes: number): Promise<ClaimedCompany[]>;
  save(companyId: string, contacts: FoundContact[]): Promise<SavedLookup>;
  fail(companyId: string): Promise<void>;
}

export interface LookupSettings {
  ttlDays: number;
  dailyCap: number;
  perCall: number;
  retryMinutes: number;
  maxPendingHours: number;
  maxContacts: number;
  timeoutMs: number;
}

export const DEFAULT_LOOKUP_SETTINGS: LookupSettings = {
  ttlDays: CONTACTS.lookupTtlDays,
  dailyCap: CONTACTS.lookupsPerDay,
  perCall: CONTACTS.lookupsPerCall,
  retryMinutes: CONTACTS.errorRetryMinutes,
  maxPendingHours: CONTACTS.routePendingMaxHours,
  maxContacts: CONTACTS.maxContactsPerCompany,
  timeoutMs: CONTACTS.providerTimeoutMs,
};

export interface LookupSummary {
  provider: string | null;
  refreshed: number;
  routedKnown: number;
  expired: number;
  claimed: number;
  found: number;
  notFound: number;
  failed: number;
  contactsStored: number;
  /** Provider requests and credits used in this run (counts only; T36). */
  providerRequests: number;
  providerCredits: number;
  /** Short reasons for failures, no company names or addresses, such as "timeout" or "db_42883". */
  errors: string[];
}

function failureReason(error: unknown): string {
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  // Provider errors carry a short reason, such as HunterError "quota" (T36).
  if (error instanceof Error && "reason" in error && typeof error.reason === "string") {
    return `provider_${error.reason}`;
  }
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return `db_${error.code}`;
  }
  return "provider_error";
}

export async function runContactLookups(input: {
  finder: EmailFinder | null;
  store: ContactLookupStore;
  settings?: Partial<LookupSettings>;
}): Promise<LookupSummary> {
  const s = { ...DEFAULT_LOOKUP_SETTINGS, ...input.settings };
  const { finder, store } = input;
  const errors: string[] = [];
  const housekeeping = async (step: () => Promise<number>) => {
    try {
      return await step();
    } catch (error) {
      errors.push(failureReason(error));
      return 0;
    }
  };
  const summary: LookupSummary = {
    provider: finder?.id ?? null,
    refreshed: await housekeeping(() => store.refreshStale(s.ttlDays)),
    routedKnown: await housekeeping(() => store.applyKnownRoutes()),
    expired: await housekeeping(() => store.expirePending(s.maxPendingHours)),
    claimed: 0,
    found: 0,
    notFound: 0,
    failed: 0,
    contactsStored: 0,
    providerRequests: 0,
    providerCredits: 0,
    errors,
  };
  // Lookups off: nothing is claimed or counted, and jobs reach Apply directly through the timeout.
  if (!finder) return summary;

  const companies = await store.claim(s.perCall, s.dailyCap, s.retryMinutes);
  summary.claimed = companies.length;
  for (const company of companies) {
    try {
      const found = await withTimeout(s.timeoutMs, (signal) =>
        finder.findContacts({
          companyName: company.name,
          companyDomain: company.domain,
          roleHints: company.roleHints,
          signal,
        }),
      );
      const contacts = cleanContacts(Array.isArray(found) ? found : [], {
        companyDomain: company.domain,
        providerId: finder.id,
        max: s.maxContacts,
      });
      const saved = await store.save(company.id, contacts);
      summary.contactsStored += saved.stored;
      if (saved.status === "found") summary.found += 1;
      else summary.notFound += 1;
    } catch (error) {
      summary.failed += 1;
      summary.errors.push(failureReason(error));
      try {
        await store.fail(company.id);
      } catch (failError) {
        // The claim is released by recover_stuck_work after 15 minutes.
        summary.errors.push(failureReason(failError));
      }
    }
  }
  const stats = finder.stats?.();
  if (stats) {
    summary.providerRequests = stats.requests;
    summary.providerCredits = stats.creditsUsed;
  }
  return summary;
}
