// GENERATED from src/lib/gmail/send.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { decryptToken } from "./gmail-crypto.ts";

/**
 * Gmail sending for send-outreach (task T22, rules.md section 9). Runtime-neutral (Node and Deno): no env
 * reads, the caller passes the OAuth client and the encryption key. Every outcome is classified, and only a
 * result that proves nothing was sent may lead to another attempt:
 * - sent: Gmail accepted the email.
 * - not_sent: Gmail or Google refused before accepting it. `retry` marks causes that pass with time.
 * - unknown: timeout, network error or a Gmail server error. It may have been sent: never retried.
 * Logs and results carry codes only, never tokens, addresses or text.
 */

export type NotSentCode =
  "gmail_auth" | "gmail_rejected" | "gmail_forbidden" | "google_unavailable" | "internal";

export type SendOutcome =
  | { status: "sent"; messageId: string | null; threadId: string | null }
  | { status: "not_sent"; code: NotSentCode; retry: boolean }
  | { status: "unknown" };

export interface OutgoingMail {
  /** gmail_connections.refresh_token_encrypted of the sending user. */
  refreshTokenEncrypted: string;
  /** base64url RFC 2822 message from buildRawMessage. */
  raw: string;
  /** Gmail thread of the first email, so a follow-up lands in the same thread in the sender's Gmail (T39). */
  threadId?: string | null;
}

/** The seam tests replace with a mock. Implementations must not throw. */
export interface MailSender {
  send(mail: OutgoingMail): Promise<SendOutcome>;
}

export interface GmailSenderConfig {
  clientId: string;
  clientSecret: string;
  /** TOKEN_ENCRYPTION_KEY: 32 bytes as base64. */
  encryptionKey: string;
  fetchImpl?: typeof fetch;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

type AccessResult = { ok: true; token: string } | { ok: false; outcome: SendOutcome };

async function accessToken(config: GmailSenderConfig, refreshTokenEncrypted: string): Promise<AccessResult> {
  const fetchImpl = config.fetchImpl ?? fetch;
  let refreshToken: string;
  try {
    refreshToken = await decryptToken(refreshTokenEncrypted, config.encryptionKey);
  } catch {
    return { ok: false, outcome: { status: "not_sent", code: "internal", retry: false } };
  }

  let response: Response;
  try {
    response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // Nothing was sent yet: Google was not reachable for the token.
    return { ok: false, outcome: { status: "not_sent", code: "google_unavailable", retry: true } };
  }
  if (response.status >= 500 || response.status === 429) {
    return { ok: false, outcome: { status: "not_sent", code: "google_unavailable", retry: true } };
  }
  if (!response.ok) {
    // invalid_grant and similar: the user revoked access or the token expired. Reconnect needed.
    return { ok: false, outcome: { status: "not_sent", code: "gmail_auth", retry: false } };
  }
  const data = (await response.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!data || typeof data.access_token !== "string" || !data.access_token) {
    return { ok: false, outcome: { status: "not_sent", code: "google_unavailable", retry: true } };
  }
  return { ok: true, token: data.access_token };
}

/** Maps a Gmail send response status to an outcome (exported for tests). */
export function classifySendStatus(status: number): SendOutcome | null {
  if (status >= 200 && status < 300) return null; // sent; ids read by the caller
  if (status === 429) return { status: "not_sent", code: "google_unavailable", retry: true };
  if (status === 401) return { status: "not_sent", code: "gmail_auth", retry: false };
  if (status === 403) return { status: "not_sent", code: "gmail_forbidden", retry: false };
  if (status >= 400 && status < 500) return { status: "not_sent", code: "gmail_rejected", retry: false };
  // 5xx or anything else: Gmail may have accepted it.
  return { status: "unknown" };
}

export function createGmailSender(config: GmailSenderConfig): MailSender {
  const fetchImpl = config.fetchImpl ?? fetch;
  return {
    async send(mail) {
      const access = await accessToken(config, mail.refreshTokenEncrypted);
      if (!access.ok) return access.outcome;

      let response: Response;
      try {
        response = await fetchImpl(SEND_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${access.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(
            mail.threadId ? { raw: mail.raw, threadId: mail.threadId } : { raw: mail.raw },
          ),
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        // Timeout or network error after the request left: outcome unknown.
        return { status: "unknown" };
      }

      const refused = classifySendStatus(response.status);
      if (refused) return refused;
      const data = (await response.json().catch(() => null)) as { id?: unknown; threadId?: unknown } | null;
      return {
        status: "sent",
        messageId: typeof data?.id === "string" ? data.id : null,
        threadId: typeof data?.threadId === "string" ? data.threadId : null,
      };
    },
  };
}
