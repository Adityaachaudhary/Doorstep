/** Build an RFC 2822 message for the Gmail API (users.messages.send expects base64url "raw"). */

export interface RawMessageInput {
  from: string; // "Name <address>" or "address"
  to: string;
  subject: string;
  body: string; // user-approved text, without the footer
  optOutUrl: string;
  optOutLine?: string;
}

const CRLF = "\r\n";

/** RFC 2047 encoded-word for non-ASCII subjects. */
export function encodeHeader(value: string): string {
  if (/^[\x00-\x7F]*$/.test(value) && !/[\r\n]/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value.replace(/[\r\n]+/g, " "), "utf8").toString("base64")}?=`;
}

/** Header values must never contain line breaks (header injection). */
export function assertSafeHeader(value: string, name: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`Invalid ${name} header`);
  return value;
}

export function buildOptOutFooter(optOutUrl: string, line?: string): string {
  const text = line ?? "If you would rather not hear from me, opt out here and I will not contact you again:";
  return `${text}${CRLF}${optOutUrl}`;
}

/** Wrap base64 at 76 characters as MIME requires. */
function wrapBase64(text: string): string {
  const b64 = Buffer.from(text, "utf8").toString("base64");
  return b64.replace(/(.{76})/g, `$1${CRLF}`);
}

export function buildRawMessage(input: RawMessageInput): string {
  const footer = buildOptOutFooter(input.optOutUrl, input.optOutLine);
  const text = `${input.body.replace(/\r?\n/g, CRLF)}${CRLF}${CRLF}--${CRLF}${footer}${CRLF}`;

  const headers = [
    `From: ${assertSafeHeader(input.from, "From")}`,
    `To: ${assertSafeHeader(input.to, "To")}`,
    `Subject: ${encodeHeader(input.subject)}`,
    `List-Unsubscribe: <${assertSafeHeader(input.optOutUrl, "List-Unsubscribe")}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];

  const message = `${headers.join(CRLF)}${CRLF}${CRLF}${wrapBase64(text)}`;
  return Buffer.from(message, "utf8").toString("base64url");
}
