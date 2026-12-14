import { z } from "zod";

/**
 * The short-lived cookie that ties a Google consent screen to the browser and user that started it
 * (task T20). It holds the OAuth state and the PKCE verifier; it is httpOnly, so scripts cannot read it,
 * and it is scoped to the Gmail API routes.
 */

export const GMAIL_STATE_COOKIE = "doorstep_gmail_oauth";
export const GMAIL_STATE_MAX_AGE_SECONDS = 600;
export const GMAIL_COOKIE_PATH = "/api/gmail";

const stateSchema = z.object({
  state: z.string().min(32).max(100),
  verifier: z.string().min(43).max(128),
  userId: z.string().uuid(),
  expiresAt: z.number().int(),
});
export type GmailConnectState = z.infer<typeof stateSchema>;

export function encodeConnectState(value: GmailConnectState): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeConnectState(raw: string | undefined): GmailConnectState | null {
  if (!raw) return null;
  try {
    const parsed = stateSchema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Constant-time comparison of two strings. */
export function sameString(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

/** Why a callback is refused, or null when the cookie matches this user and this state. */
export function checkCallbackState(
  cookie: GmailConnectState | null,
  input: { state: string | null; userId: string; now: number },
): "missing" | "expired" | "mismatch" | null {
  if (!cookie || !input.state) return "missing";
  if (cookie.expiresAt < input.now) return "expired";
  if (!sameString(cookie.state, input.state) || cookie.userId !== input.userId) return "mismatch";
  return null;
}

/** Messages for /settings?gmail=<result>. Unknown values show nothing. */
export const GMAIL_RESULTS = {
  connected: { tone: "success", text: "Gmail is connected. Approved emails will send from this address." },
  denied: { tone: "info", text: "Gmail was not connected because you cancelled on Google." },
  scope_missing: {
    tone: "error",
    text: "Gmail was not connected: Google did not grant permission to send email. Connect again and tick the box to send email on your behalf.",
  },
  expired: { tone: "error", text: "The connection request expired. Connect Gmail again." },
  failed: { tone: "error", text: "Gmail could not be connected. Try again in a moment." },
  not_configured: { tone: "error", text: "Gmail connection is not set up on this server yet." },
} as const;
export type GmailResult = keyof typeof GMAIL_RESULTS;

export function parseGmailResult(value: unknown): GmailResult | null {
  return typeof value === "string" && Object.hasOwn(GMAIL_RESULTS, value) ? (value as GmailResult) : null;
}
