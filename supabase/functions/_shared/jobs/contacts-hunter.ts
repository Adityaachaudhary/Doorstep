// GENERATED from src/lib/contacts/hunter.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { CONTACTS } from "./constants.ts";
import type { EmailStatus } from "./domain.ts";
import type { ContactRoleKind, EmailFinder, FinderStats, FoundContact } from "./contacts-types.ts";

/**
 * Hunter email finder (task T36, D-059). Runtime-neutral (plain fetch), so the same code runs in the
 * `lookup-contacts` Edge Function. One company:
 *
 * 1. One Domain Search on the company's domain (one credit for up to 10 addresses). Only addresses Hunter
 *    saw on a public page (`provenance: "found"`) are used. Addresses Hunter worked out from a name and the
 *    company's email pattern ("inferred") are never used, and Doorstep never builds one itself (D-038).
 * 2. The addresses are put in Doorstep's order: founder or CEO, then CTO or an engineering leader, then
 *    talent or HR, then a generic hiring or careers inbox. Other people and other generic inboxes
 *    (info@, sales@) are dropped.
 * 3. The Email Verifier checks them in that order until one is `valid` (the backup contact: when the first
 *    choice is not verified, the next is tried), at most `CONTACTS.hunterMaxVerifications` per company.
 *    Only `valid` becomes sendable; accept-all is `risky`; addresses not reached are kept as `unknown`, so
 *    a later lookup can try them.
 *
 * Only the company domain goes to Hunter, never user data. The API key travels in the `X-API-KEY` header,
 * never in a URL. Nothing here logs; errors carry a short reason code only.
 */

const API = "https://api.hunter.io/v2";

export type HunterErrorReason = "auth" | "rate_limited" | "quota" | "bad_request" | "server" | "unexpected";

export class HunterError extends Error {
  readonly reason: HunterErrorReason;
  readonly status: number;
  constructor(reason: HunterErrorReason, status: number) {
    super(`Hunter request failed: ${reason}`);
    this.name = "HunterError";
    this.reason = reason;
    this.status = status;
  }
}

function reasonFor(status: number): HunterErrorReason {
  if (status === 401) return "auth";
  if (status === 403) return "rate_limited";
  if (status === 429) return "quota";
  if (status >= 500) return "server";
  if (status >= 400) return "bad_request";
  return "unexpected";
}

interface HunterSource {
  uri?: unknown;
  still_on_page?: unknown;
}

export interface HunterDomainEmail {
  value?: unknown;
  type?: unknown;
  provenance?: unknown;
  confidence?: unknown;
  sources?: unknown;
  first_name?: unknown;
  last_name?: unknown;
  position?: unknown;
  seniority?: unknown;
  department?: unknown;
}

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const FOUNDER = /\b(co-?founder|founder|ceo|chief executive|owner|managing director|president)\b/;
const LEADER =
  /\b(cto|chief technology|chief technical|chief product|cpo|vp|vice president|head of|director|engineering manager|engineering lead|tech lead|technical lead|lead engineer|principal engineer)\b/;
const HIRING =
  /\b(recruit\w*|talent|hiring|hr|human resources|people (?:partner|operations|ops)|head of people|staffing)\b/;
const HIRING_INBOX =
  /^(jobs?|careers?|hiring|recruit(?:ing|ment|er)?|talent|hr|people|join(?:us)?|work(?:withus)?|apply)$/;

/** Which kind of contact a Domain Search address is, or null when Doorstep would not write to it. */
export function roleKindOf(email: HunterDomainEmail): ContactRoleKind | null {
  const address = str(email.value).toLowerCase();
  const local = address.slice(0, address.indexOf("@"));
  if (str(email.type) === "generic") return HIRING_INBOX.test(local) ? "generic" : null;
  const position = str(email.position).toLowerCase();
  const department = str(email.department).toLowerCase();
  if (FOUNDER.test(position)) return "founder";
  if (LEADER.test(position)) return "leader";
  if (HIRING.test(position) || department === "hr") return "hiring";
  return null;
}

const ORDER: Record<ContactRoleKind, number> = { founder: 0, leader: 1, hiring: 2, generic: 3 };

/** The public page the address was seen on (still there first), or "hunter.io" when none is given. */
export function foundFromOf(email: HunterDomainEmail): string {
  const sources = (Array.isArray(email.sources) ? email.sources : []) as HunterSource[];
  const pages = sources
    .map((s) => ({ uri: str(s?.uri), live: s?.still_on_page === true }))
    .filter((s) => /^https?:\/\//i.test(s.uri) && s.uri.length <= 500);
  const pick = pages.find((s) => s.live) ?? pages[0];
  return pick?.uri ?? "hunter.io";
}

export interface RankedCandidate {
  contact: FoundContact;
  confidence: number;
}

/** The Domain Search addresses Doorstep may write to, best first. */
export function rankDomainEmails(emails: readonly HunterDomainEmail[]): RankedCandidate[] {
  const out: Array<RankedCandidate & { kind: ContactRoleKind }> = [];
  for (const email of emails) {
    const address = str(email.value).toLowerCase();
    if (!address.includes("@")) continue;
    if (str(email.provenance) !== "found") continue; // never inferred from a name pattern (D-038)
    const kind = roleKindOf(email);
    if (!kind) continue;
    const name = [str(email.first_name), str(email.last_name)].filter(Boolean).join(" ");
    out.push({
      kind,
      confidence: typeof email.confidence === "number" ? email.confidence : 0,
      contact: {
        email: address,
        emailStatus: "unknown",
        source: "hunter",
        roleKind: kind,
        fullName: name || undefined,
        title: str(email.position) || undefined,
        foundFrom: foundFromOf(email),
      },
    });
  }
  return out
    .sort(
      (a, b) =>
        ORDER[a.kind] - ORDER[b.kind] ||
        b.confidence - a.confidence ||
        a.contact.email.localeCompare(b.contact.email),
    )
    .map(({ contact, confidence }) => ({ contact, confidence }));
}

/** Email Verifier status to Doorstep's status. Only "valid" is sendable; accept-all is risky. */
export function statusFromVerifier(status: string): EmailStatus {
  if (status === "valid") return "valid";
  if (status === "accept_all") return "risky";
  if (status === "invalid" || status === "disposable" || status === "webmail") return "invalid";
  return "unknown";
}

export interface HunterFinderOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  /** Injected in tests. */
  now?: () => number;
  searchLimit?: number;
  maxVerifications?: number;
  requestTimeoutMs?: number;
  verifyBudgetMs?: number;
}

function combinedSignal(outer: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!outer) return timeout;
  return typeof AbortSignal.any === "function" ? AbortSignal.any([outer, timeout]) : outer;
}

export function createHunterEmailFinder(options: HunterFinderOptions): EmailFinder {
  const doFetch = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());
  const searchLimit = options.searchLimit ?? CONTACTS.hunterSearchLimit;
  const maxVerifications = options.maxVerifications ?? CONTACTS.hunterMaxVerifications;
  const requestTimeoutMs = options.requestTimeoutMs ?? CONTACTS.hunterRequestTimeoutMs;
  const verifyBudgetMs = options.verifyBudgetMs ?? CONTACTS.hunterVerifyBudgetMs;
  const stats: FinderStats = { requests: 0, creditsUsed: 0 };

  async function get(path: string, params: Record<string, string>, signal?: AbortSignal) {
    const url = `${API}/${path}?${new URLSearchParams(params).toString()}`;
    stats.requests += 1;
    const response = await doFetch(url, {
      method: "GET",
      headers: { Accept: "application/json", "X-API-KEY": options.apiKey },
      signal: combinedSignal(signal, requestTimeoutMs),
    });
    const credits = Number(response.headers.get("X-Credits-Used"));
    if (Number.isFinite(credits) && credits > 0) stats.creditsUsed += credits;
    return response;
  }

  async function verify(email: string, signal?: AbortSignal): Promise<{ status: EmailStatus | "claimed"; date?: string }> {
    let response: Response;
    try {
      response = await get("email-verifier", { email }, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      return { status: "unknown" }; // this request timed out: the address stays unverified
    }
    // 202: still running; 222: the mail server answered oddly. Neither is a verdict.
    if (response.status === 202 || response.status === 222) {
      await response.text().catch(() => "");
      return { status: "unknown" };
    }
    if (response.status === 451) {
      // The person asked Hunter to stop processing their data: Doorstep does not keep the address either.
      await response.text().catch(() => "");
      return { status: "claimed" };
    }
    if (!response.ok) {
      await response.text().catch(() => "");
      if (response.status === 400) return { status: "unknown" };
      throw new HunterError(reasonFor(response.status), response.status);
    }
    const body = (await response.json().catch(() => null)) as {
      data?: { status?: unknown; verification?: { date?: unknown } | null };
    } | null;
    const status = statusFromVerifier(str(body?.data?.status));
    const date = str(body?.data?.verification?.date);
    return { status, date: date || undefined };
  }

  return {
    id: "hunter",
    stats: () => ({ ...stats }),
    async findContacts({ companyDomain, signal }): Promise<FoundContact[]> {
      const domain = (companyDomain ?? "").trim().toLowerCase().replace(/^www\./, "");
      if (!domain) return [];
      const started = now();

      const response = await get(
        "domain-search",
        { domain, limit: String(searchLimit), provenance: "found" },
        signal,
      );
      if (!response.ok) {
        await response.text().catch(() => "");
        throw new HunterError(reasonFor(response.status), response.status);
      }
      const body = (await response.json().catch(() => null)) as {
        data?: { emails?: unknown; webmail?: unknown; disposable?: unknown };
      } | null;
      // A webmail or disposable "company" domain would mean writing to strangers' private inboxes.
      if (body?.data?.webmail === true || body?.data?.disposable === true) return [];
      const emails = Array.isArray(body?.data?.emails) ? (body!.data!.emails as HunterDomainEmail[]) : [];
      const ranked = rankDomainEmails(emails).map((r) => r.contact);

      const result: FoundContact[] = [];
      let verified = 0;
      let foundValid = false;
      for (const contact of ranked) {
        const canVerify =
          !foundValid && verified < maxVerifications && now() - started < verifyBudgetMs;
        if (!canVerify) {
          result.push(contact); // kept as unknown: a later lookup may verify it
          continue;
        }
        verified += 1;
        const outcome = await verify(contact.email, signal);
        if (outcome.status === "claimed") continue;
        const checked: FoundContact = { ...contact, emailStatus: outcome.status };
        if (outcome.status !== "unknown") checked.verifiedAt = outcome.date ?? new Date(now()).toISOString();
        if (outcome.status === "valid") foundValid = true;
        result.push(checked);
      }
      return result;
    },
  };
}
