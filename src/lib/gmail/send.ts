import { AppError } from "@/lib/errors";

export interface MailSender {
  send(input: {
    userId: string;
    to: string;
    subject: string;
    bodyText: string;
    idempotencyKey: string;
  }): Promise<{ messageId: string; threadId: string }>;
}

/**
 * Low-level Gmail send. The caller (send-outreach, task T22) must have already checked approval, suppression,
 * caps and idempotency. NEVER retry automatically when the outcome is unknown (docs/rules.md section 9).
 */
export async function sendRawViaGmail(
  accessToken: string,
  raw: string,
): Promise<{ messageId: string; threadId: string }> {
  let response: Response;
  try {
    response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    // Timeout or network error: outcome unknown.
    throw new AppError(
      "GMAIL_SEND_FAILED",
      "The email may not have been sent. Check your Gmail sent folder before retrying.",
      error,
    );
  }
  if (!response.ok) {
    throw new AppError("GMAIL_SEND_FAILED", "Gmail did not accept the email.");
  }
  const data = (await response.json()) as { id: string; threadId: string };
  return { messageId: data.id, threadId: data.threadId };
}
