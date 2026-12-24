// GENERATED from src/lib/digest/email.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * The daily digest email (task T42, D-069): the jobs matched since the last digest, as plain text, with a
 * link to the feed and an unsubscribe link. No job description, contact or email text from the user's
 * account is included. Runtime-neutral: copied into the Edge Functions.
 */

export interface DigestJob {
  id: string;
  title: string;
  company: string;
  location: string | null;
  score: number;
}

export interface DigestInput {
  name: string | null;
  total: number;
  jobs: DigestJob[];
  appUrl: string;
  unsubscribeUrl: string;
}

const clean = (value: string, max: number) =>
  value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export function digestUnsubscribeUrl(appUrl: string, token: string): string {
  return new URL(`/digest/unsubscribe/${encodeURIComponent(token)}`, appUrl).toString();
}

/** The List-Unsubscribe target: mail clients POST to it for one-click unsubscribe (RFC 8058). */
export function digestOneClickUrl(appUrl: string, token: string): string {
  const url = new URL("/api/digest/unsubscribe", appUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

export function buildDigestEmail(input: DigestInput): { subject: string; text: string } {
  const count = Math.max(input.total, input.jobs.length);
  const subject = count === 1 ? "1 new job match on Doorstep" : `${count} new job matches on Doorstep`;
  const feed = new URL("/jobs", input.appUrl).toString();
  const first = input.name ? clean(input.name, 60).split(" ")[0] : "";
  const lines = [
    first ? `Hi ${first},` : "Hi,",
    "",
    count === 1
      ? "Doorstep found a new job that matches your profile:"
      : `Doorstep found ${count} new jobs that match your profile:`,
    "",
    ...input.jobs.map((job) => {
      const where = job.location ? ` (${clean(job.location, 60)})` : "";
      return `- ${clean(job.title, 120)} at ${clean(job.company, 80)}${where}`;
    }),
  ];
  if (count > input.jobs.length) lines.push(`- and ${count - input.jobs.length} more`);
  lines.push(
    "",
    `See them and choose how to go after each one: ${feed}`,
    "",
    "--",
    "You get this email because the daily digest is on in your Doorstep settings.",
    `Stop these emails: ${input.unsubscribeUrl}`,
  );
  return { subject, text: lines.join("\n") };
}
