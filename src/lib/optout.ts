import { z } from "zod";

/**
 * Recipient opt-out (task T23). Pure helpers shared by the public page and the confirm route.
 * The page never says whether a token is known: an unknown token gets the same "done" answer.
 */

/** Tokens are made by claim_outreach_sends (64 hex characters); accept a safe superset. */
export const optOutTokenSchema = z
  .string()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);

export const OPTOUT_RESULTS = ["done", "limited", "error"] as const;
export type OptOutResult = (typeof OPTOUT_RESULTS)[number];

export function parseOptOutResult(value: string | string[] | undefined): OptOutResult | null {
  const v = Array.isArray(value) ? value[0] : value;
  return (OPTOUT_RESULTS as readonly string[]).includes(v ?? "") ? (v as OptOutResult) : null;
}

/** Plain confirmation text (design.md section 10). */
export const OPTOUT_MESSAGES: Record<OptOutResult, string> = {
  done: "Done. You will not be contacted again through Doorstep. You do not need to do anything else.",
  limited: "Too many requests from your network. Wait a minute, then confirm again.",
  error: "Your opt-out could not be saved. Try again in a few minutes.",
};

/** Where the confirm route sends the browser back to. Only a well-formed token goes into the path. */
export function optOutReturnPath(token: string, result: OptOutResult): string {
  const safe = optOutTokenSchema.safeParse(token);
  return safe.success ? `/optout/${safe.data}?result=${result}` : `/optout/invalid?result=${result}`;
}
