// GENERATED from src/lib/digest/mailer.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
/**
 * Transactional email for Doorstep's own messages to its users (task T42). This is never used for outreach,
 * which always goes from the user's own Gmail after their approval. Runtime-neutral (fetch only, no package).
 *
 * The provider is not chosen yet (PRD open question 6): Resend is the candidate named in Architecture.md, and
 * its adapter stays unused until the founder approves it and sets DIGEST_EMAIL_PROVIDER=resend, RESEND_API_KEY
 * and DIGEST_FROM.
 */

export interface TransactionalMail {
  to: string;
  subject: string;
  text: string;
  /** The one-click unsubscribe endpoint for the List-Unsubscribe header (RFC 8058). */
  oneClickUrl: string;
}

export type MailResult = { ok: true } | { ok: false; code: string; retryable: boolean };

export interface TransactionalMailer {
  readonly provider: string;
  send(mail: TransactionalMail): Promise<MailResult>;
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{
  ok: boolean;
  status: number;
}>;

const SAFE_HEADER = /^[^\r\n]{1,998}$/;

export function resendMailer(options: {
  apiKey: string;
  from: string;
  fetch?: FetchLike;
}): TransactionalMailer {
  const send = options.fetch ?? (fetch as unknown as FetchLike);
  if (!SAFE_HEADER.test(options.from)) throw new Error("Invalid DIGEST_FROM");
  return {
    provider: "resend",
    async send(mail) {
      if (
        !SAFE_HEADER.test(mail.to) ||
        !SAFE_HEADER.test(mail.subject) ||
        !SAFE_HEADER.test(mail.oneClickUrl)
      ) {
        return { ok: false, code: "invalid_mail", retryable: false };
      }
      let response: { ok: boolean; status: number };
      try {
        response = await send("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: options.from,
            to: [mail.to],
            subject: mail.subject,
            text: mail.text,
            headers: {
              "List-Unsubscribe": `<${mail.oneClickUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }),
        });
      } catch {
        return { ok: false, code: "network", retryable: true };
      }
      if (response.ok) return { ok: true };
      const retryable = response.status === 429 || response.status >= 500;
      return { ok: false, code: `http_${response.status}`, retryable };
    },
  };
}

/** The mailer the environment asks for, or null when none is configured (then nothing is claimed or sent). */
export function mailerFromEnv(
  env: (name: string) => string | undefined,
  fetchImpl?: FetchLike,
): TransactionalMailer | null {
  const provider = env("DIGEST_EMAIL_PROVIDER")?.trim().toLowerCase();
  if (provider !== "resend") return null;
  const apiKey = env("RESEND_API_KEY");
  const from = env("DIGEST_FROM");
  if (!apiKey || !from) return null;
  return resendMailer({ apiKey, from, fetch: fetchImpl });
}
