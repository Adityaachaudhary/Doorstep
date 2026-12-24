// GENERATED from src/lib/gmail/mime.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import { bytesToBase64, utf8ToBase64, utf8ToBase64Url } from "./base64.ts";

/** Build an RFC 2822 message for the Gmail API (users.messages.send expects base64url "raw"). */

export interface RawMessageInput {
  from: string; // "Name <address>" or "address"
  to: string;
  subject: string;
  body: string; // user-approved text, without the footer
  optOutUrl: string;
  optOutLine?: string;
  /** Message-ID Doorstep writes for this email ("<id@host>"), so a follow-up can refer to it (T39). */
  messageId?: string;
  /** For a follow-up: the Message-ID of the email it answers. */
  inReplyTo?: string;
  /** For a follow-up: every earlier Message-ID of the thread, oldest first. */
  references?: readonly string[];
  /** The user's resume as a PDF (T41). The message becomes multipart/mixed. */
  attachment?: MessageAttachment;
}

export interface MessageAttachment {
  /** Plain file name ending in .pdf. */
  filename: string;
  data: Uint8Array;
}

/** Gmail's own limit is 25 MB; Doorstep keeps resumes small so the email is not flagged. */
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

const CRLF = "\r\n";

/** The fixed opt-out line (appflow.md 10.3). The editor shows the same text; it cannot be removed. */
export const OPT_OUT_LINE =
  "If you would rather not hear from me, opt out here and I will not contact you again:";

/** RFC 2047 encoded-word for non-ASCII subjects. */
export function encodeHeader(value: string): string {
  if (/^[\x00-\x7F]*$/.test(value) && !/[\r\n]/.test(value)) return value;
  return `=?UTF-8?B?${utf8ToBase64(value.replace(/[\r\n]+/g, " "))}?=`;
}

/** Header values must never contain line breaks (header injection). */
export function assertSafeHeader(value: string, name: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`Invalid ${name} header`);
  return value;
}

/**
 * "Name <address>" with the user's real name (rules.md section 9: honest sender identity). The name is
 * quoted, or encoded when it is not plain ASCII; an empty name gives the bare address.
 */
export function formatAddress(name: string, email: string): string {
  const address = assertSafeHeader(email.trim(), "address");
  const clean = name
    .replace(/[\r\n"\\<>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return address;
  const display = /^[\x20-\x7E]*$/.test(clean) ? `"${clean}"` : encodeHeader(clean);
  return `${display} <${address}>`;
}

export function buildOptOutFooter(optOutUrl: string, line?: string): string {
  const text = line ?? OPT_OUT_LINE;
  return `${text}${CRLF}${optOutUrl}`;
}

/** A Message-ID: "<" + id-left "@" + id-right + ">", no spaces or line breaks (RFC 5322 3.6.4). */
const MESSAGE_ID_RE = /^<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+>$/;

export function assertMessageId(value: string, name: string): string {
  if (!MESSAGE_ID_RE.test(value) || value.length > 250) throw new Error(`Invalid ${name} header`);
  return value;
}

/** Wrap base64 at 76 characters as MIME requires. */
function wrapBase64(text: string): string {
  return wrap(utf8ToBase64(text));
}

function wrap(base64: string): string {
  return base64.replace(/(.{76})/g, `$1${CRLF}`);
}

const FILENAME_RE = /^[A-Za-z0-9 ._()-]{1,100}\.pdf$/;

export function assertAttachment(a: MessageAttachment): MessageAttachment {
  if (!FILENAME_RE.test(a.filename)) throw new Error("Invalid attachment name");
  if (a.data.byteLength < 5 || a.data.byteLength > MAX_ATTACHMENT_BYTES)
    throw new Error("Invalid attachment size");
  // Every PDF starts with "%PDF-".
  const magic = String.fromCharCode(...a.data.subarray(0, 5));
  if (magic !== "%PDF-") throw new Error("Attachment is not a PDF");
  return a;
}

/** A boundary that cannot appear in base64 text (it contains characters base64 never uses). */
export function mimeBoundary(random: () => string = () => crypto.randomUUID()): string {
  return `=_doorstep_${random().replace(/[^A-Za-z0-9]/g, "")}`;
}

export function buildRawMessage(input: RawMessageInput, boundary: string = mimeBoundary()): string {
  const footer = buildOptOutFooter(input.optOutUrl, input.optOutLine);
  const text = `${input.body.replace(/\r?\n/g, CRLF)}${CRLF}${CRLF}--${CRLF}${footer}${CRLF}`;

  const headers = [
    `From: ${assertSafeHeader(input.from, "From")}`,
    `To: ${assertSafeHeader(input.to, "To")}`,
    `Subject: ${encodeHeader(input.subject)}`,
    ...(input.messageId ? [`Message-ID: ${assertMessageId(input.messageId, "Message-ID")}`] : []),
    ...(input.inReplyTo ? [`In-Reply-To: ${assertMessageId(input.inReplyTo, "In-Reply-To")}`] : []),
    ...(input.references && input.references.length > 0
      ? [`References: ${input.references.map((r) => assertMessageId(r, "References")).join(" ")}`]
      : []),
    `List-Unsubscribe: <${assertSafeHeader(input.optOutUrl, "List-Unsubscribe")}>`,
    "MIME-Version: 1.0",
  ];

  if (!input.attachment) {
    headers.push("Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64");
    return utf8ToBase64Url(`${headers.join(CRLF)}${CRLF}${CRLF}${wrapBase64(text)}`);
  }

  const file = assertAttachment(input.attachment);
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  const parts = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(text),
    `--${boundary}`,
    `Content-Type: application/pdf; name="${file.filename}"`,
    `Content-Disposition: attachment; filename="${file.filename}"`,
    "Content-Transfer-Encoding: base64",
    "",
    wrap(bytesToBase64(file.data)),
    `--${boundary}--`,
    "",
  ];
  return utf8ToBase64Url(`${headers.join(CRLF)}${CRLF}${CRLF}${parts.join(CRLF)}`);
}
