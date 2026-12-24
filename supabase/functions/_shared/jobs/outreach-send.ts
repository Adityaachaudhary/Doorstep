// GENERATED from src/lib/outreach/send.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { OUTREACH } from "./constants.ts";
import { PLANS } from "./plans.ts";
import { buildRawMessage, formatAddress } from "./gmail-mime.ts";
import type { MailSender, NotSentCode } from "./gmail-send.ts";

/**
 * The sending engine (task T22, Architecture 5.7, rules.md section 9). Runtime-neutral: the `send-outreach`
 * Edge Function runs it with the Supabase store (send-store.ts) and the Gmail sender; tests use fakes.
 * The database claim re-checks approval, recipient, Gmail connection, plan, daily cap, spacing and the
 * monthly limit, and moves each row approved -> sending (compare-and-set). This code builds the email with
 * the opt-out footer, sends it once, and records the result. An unknown outcome is failed, never retried.
 */

export interface ClaimedSend {
  id: string;
  userId: string;
  idempotencyKey: string;
  subject: string;
  body: string;
  to: string;
  fromEmail: string;
  fromName: string;
  refreshTokenEncrypted: string;
  optOutToken: string;
  /** Follow-up threading (T39): empty for a first email. */
  isFollowup: boolean;
  threadId: string | null;
  inReplyTo: string | null;
  references: string[];
}

export interface ClaimOptions {
  limit: number;
  planCaps: Record<string, { daily: number; monthly: number | null }>;
  defaultCap: number;
  minSpacingMinutes: number;
  windowStartHourUtc: number;
  stuckMinutes: number;
}

/** Reasons stored in outreach_messages.error_code by the engine and the claim. */
export type SendFailure =
  | NotSentCode
  | "send_unknown"
  | "invalid_message"
  | "recipient_blocked"
  | "gmail_not_connected"
  | "plan_no_sending"
  | "monthly_limit";

export interface SendStore {
  claim(options: ClaimOptions): Promise<ClaimedSend[]>;
  complete(
    id: string,
    key: string,
    ids: { messageId: string | null; threadId: string | null; rfcMessageId: string },
  ): Promise<void>;
  /** `unknown`: the email may have been sent (no refund, the user is told to check Gmail). */
  fail(id: string, key: string, code: SendFailure, unknown: boolean): Promise<void>;
  /** Nothing was sent, temporary cause: back to approved, tried again after `retryMinutes`. */
  release(id: string, key: string, retryMinutes: number): Promise<void>;
}

export interface SendSummary {
  claimed: number;
  sent: number;
  failed: number;
  released: number;
  unknown: number;
  /** Codes only: no ids, addresses or text. */
  results: Array<{ status: "sent" | "failed" | "released" | "unknown" | "unsaved"; code?: string }>;
}

/** Plan caps from config/plans.ts, passed to the database claim. */
export function planCaps(): ClaimOptions["planCaps"] {
  return Object.fromEntries(
    Object.values(PLANS).map((p) => [p.id, { daily: p.maxDailySendCap, monthly: p.limits.outreach_sent }]),
  );
}

export function defaultClaimOptions(limit: number = OUTREACH.sendsPerCall): ClaimOptions {
  return {
    limit,
    planCaps: planCaps(),
    defaultCap: OUTREACH.defaultDailySendCap,
    minSpacingMinutes: OUTREACH.minSpacingMinutes,
    windowStartHourUtc: OUTREACH.sendWindowStartHourUtc,
    stuckMinutes: OUTREACH.sendStuckMinutes,
  };
}

export function optOutUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/optout/${encodeURIComponent(token)}`;
}

/**
 * A new Message-ID for one email (T39): a random id on the app's host name. Doorstep writes it itself
 * because the gmail.send scope cannot read the sent message back to learn the one Gmail would add.
 */
export function newMessageId(appUrl: string, random: () => string = () => crypto.randomUUID()): string {
  let host = "doorstep.invalid";
  try {
    host = new URL(appUrl).hostname || host;
  } catch {
    // keep the fallback host
  }
  return `<${random().replace(/[^A-Za-z0-9-]/g, "")}.doorstep@${host.replace(/[^A-Za-z0-9.-]/g, "")}>`;
}

/** The email exactly as it is sent: the user's approved text plus the fixed opt-out footer. */
export function buildOutgoingRaw(message: ClaimedSend, appUrl: string, messageId?: string): string {
  return buildRawMessage({
    from: formatAddress(message.fromName, message.fromEmail),
    to: message.to,
    subject: message.subject,
    body: message.body,
    optOutUrl: optOutUrl(appUrl, message.optOutToken),
    messageId,
    inReplyTo: message.isFollowup ? (message.inReplyTo ?? undefined) : undefined,
    references: message.isFollowup ? message.references : undefined,
  });
}

export async function runSends(input: {
  store: SendStore;
  sender: MailSender;
  appUrl: string;
  options?: ClaimOptions;
}): Promise<SendSummary> {
  const claimed = await input.store.claim(input.options ?? defaultClaimOptions());
  const summary: SendSummary = {
    claimed: claimed.length,
    sent: 0,
    failed: 0,
    released: 0,
    unknown: 0,
    results: [],
  };

  for (const message of claimed) {
    // Saving the result can fail; the row then stays in 'sending' and the claim fails it as send_unknown
    // after the stuck timeout. It is never sent again.
    const record = async (
      status: "sent" | "failed" | "released" | "unknown",
      code: string | undefined,
      save: () => Promise<void>,
    ) => {
      try {
        await save();
        summary[status]++;
        summary.results.push(code ? { status, code } : { status });
      } catch {
        summary.results.push(code ? { status: "unsaved", code } : { status: "unsaved" });
      }
    };

    let raw: string;
    const rfcMessageId = newMessageId(input.appUrl);
    try {
      raw = buildOutgoingRaw(message, input.appUrl, rfcMessageId);
    } catch {
      await record("failed", "invalid_message", () =>
        input.store.fail(message.id, message.idempotencyKey, "invalid_message", false),
      );
      continue;
    }

    const outcome = await input.sender
      .send({
        refreshTokenEncrypted: message.refreshTokenEncrypted,
        raw,
        threadId: message.isFollowup ? message.threadId : null,
      })
      .catch(() => ({ status: "unknown" }) as const);

    if (outcome.status === "sent") {
      await record("sent", undefined, () =>
        input.store.complete(message.id, message.idempotencyKey, {
          messageId: outcome.messageId,
          threadId: outcome.threadId,
          rfcMessageId,
        }),
      );
    } else if (outcome.status === "unknown") {
      await record("unknown", "send_unknown", () =>
        input.store.fail(message.id, message.idempotencyKey, "send_unknown", true),
      );
    } else if (outcome.retry) {
      await record("released", outcome.code, () =>
        input.store.release(message.id, message.idempotencyKey, OUTREACH.sendRetryMinutes),
      );
    } else {
      await record("failed", outcome.code, () =>
        input.store.fail(message.id, message.idempotencyKey, outcome.code, false),
      );
    }
  }
  return summary;
}

/** What the outreach page says for each error_code. */
export const SEND_FAILURE_MESSAGES: Record<string, string> = {
  send_unknown:
    "We could not confirm whether Gmail sent this email. Check the Sent folder in your Gmail before you try again.",
  gmail_auth:
    "Your Gmail connection stopped working. Nothing was sent. Reconnect Gmail in Settings, then try again.",
  gmail_not_connected:
    "Gmail was not connected when this email was due. Nothing was sent. Connect Gmail in Settings, then try again.",
  gmail_rejected: "Gmail did not accept this email. Nothing was sent. Edit it and try again.",
  gmail_forbidden:
    "Gmail refused to send this email, often because of a Gmail sending limit. Nothing was sent. Try again later.",
  recipient_blocked: "This address can no longer be contacted. Nothing was sent.",
  plan_no_sending: "Your plan does not include sending. Nothing was sent.",
  monthly_limit: "You reached this month's sending limit on your plan. Nothing was sent.",
  invalid_message: "This email could not be prepared for sending. Nothing was sent. Edit it and try again.",
  google_unavailable: "Google could not be reached. Nothing was sent. Try again.",
  internal: "Something went wrong before sending. Nothing was sent. Try again.",
  thread_closed: "This follow-up was not sent because the thread was marked as replied or bounced.",
  thread_replied: "This follow-up was cancelled because you marked the thread as replied.",
  recipient_bounced: "This follow-up was cancelled because an earlier email to this address bounced.",
};

export function sendFailureMessage(code: string | null): string {
  return (code && SEND_FAILURE_MESSAGES[code]) || "This email was not sent. You can try again.";
}

/** Retrying makes no sense when the recipient cannot be contacted any more. */
export const canRetrySend = (code: string | null) => code !== "recipient_blocked";
