// GENERATED from src/lib/digest/run.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { DIGEST } from "./constants.ts";
import { buildDigestEmail, digestOneClickUrl, digestUnsubscribeUrl, type DigestJob } from "./digest-email.ts";
import type { TransactionalMailer } from "./digest-mailer.ts";

/**
 * One send-digest batch (task T42): claim the users whose digest is due (claiming marks it sent, so nobody
 * gets two in a day), build each email and send it. A failed send is counted and skipped until the next day.
 * The summary holds counts and codes only, never an address.
 */

export interface ClaimedDigest {
  userId: string;
  email: string;
  name: string | null;
  unsubscribeToken: string;
  total: number;
  jobs: DigestJob[];
}

export interface DigestStore {
  claim(limit: number): Promise<ClaimedDigest[]>;
}

export interface DigestSummary {
  claimed: number;
  sent: number;
  failed: number;
  codes: Record<string, number>;
}

export async function runDigests(input: {
  store: DigestStore;
  mailer: TransactionalMailer;
  appUrl: string;
  limit?: number;
}): Promise<DigestSummary> {
  const claimed = await input.store.claim(input.limit ?? DIGEST.batch);
  const summary: DigestSummary = { claimed: claimed.length, sent: 0, failed: 0, codes: {} };
  for (const digest of claimed) {
    const unsubscribeUrl = digestUnsubscribeUrl(input.appUrl, digest.unsubscribeToken);
    const { subject, text } = buildDigestEmail({
      name: digest.name,
      total: digest.total,
      jobs: digest.jobs.slice(0, DIGEST.maxJobs),
      appUrl: input.appUrl,
      unsubscribeUrl,
    });
    const result = await input.mailer.send({
      to: digest.email,
      subject,
      text,
      oneClickUrl: digestOneClickUrl(input.appUrl, digest.unsubscribeToken),
    });
    if (result.ok) {
      summary.sent += 1;
    } else {
      summary.failed += 1;
      summary.codes[result.code] = (summary.codes[result.code] ?? 0) + 1;
    }
  }
  return summary;
}
