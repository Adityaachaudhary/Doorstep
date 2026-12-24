/**
 * Recent activity for the dashboard (task T24, Architecture 5.8). Built from the timestamps already on
 * outreach_messages and direct_applications, so no extra table is needed. Only what Doorstep knows: a reply
 * or bounce only when the user marked it (T39; Doorstep cannot read the inbox), no delivery status and no
 * proof of application (appflow.md 11).
 */

export interface OutreachActivityRow {
  id: string;
  status: string;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
  sent_at: string | null;
  error_code: string | null;
  /** T39: absent on rows read before migration 0028. */
  type?: "initial" | "followup";
  replied_at?: string | null;
  bounced_at?: string | null;
  title: string;
  company: string;
}

export interface ApplicationActivityRow {
  id: string;
  status: string;
  created_at: string;
  updated_at: string;
  docs_approved_at: string | null;
  applied_at: string | null;
  title: string;
  company: string;
}

export type ActivityTone = "neutral" | "success" | "danger";

export interface ActivityEvent {
  key: string;
  at: string;
  label: string;
  title: string;
  company: string;
  href: string;
  tone: ActivityTone;
}

function event(
  kind: "outreach" | "application",
  row: { id: string; title: string; company: string },
  step: string,
  at: string | null,
  label: string,
  tone: ActivityTone = "neutral",
): ActivityEvent | null {
  if (!at) return null;
  const base = kind === "outreach" ? "/outreach/" : "/applications/";
  return {
    key: `${kind}:${row.id}:${step}`,
    at,
    label,
    title: row.title,
    company: row.company,
    href: base + row.id,
    tone,
  };
}

export function outreachEvents(row: OutreachActivityRow): ActivityEvent[] {
  const noun = row.type === "followup" ? "Follow-up" : "Email";
  const events = [
    event("outreach", row, "draft", row.created_at, `${noun} drafted`),
    event("outreach", row, "approved", row.approved_at, `${noun} approved and scheduled`),
    event("outreach", row, "sent", row.sent_at, `${noun} sent`, "success"),
    event("outreach", row, "replied", row.replied_at ?? null, "You marked a reply", "success"),
    event("outreach", row, "bounced", row.bounced_at ?? null, "You marked a bounce", "danger"),
  ];
  if (row.status === "failed") {
    events.push(
      event(
        "outreach",
        row,
        "failed",
        row.updated_at,
        row.error_code === "send_unknown" ? `${noun} may not have been sent` : `${noun} not sent`,
        "danger",
      ),
    );
  }
  if (row.status === "cancelled") {
    const label =
      row.error_code === "recipient_opted_out"
        ? `${noun} cancelled, the recipient opted out`
        : row.error_code === "thread_replied"
          ? `${noun} cancelled, they replied`
          : row.error_code === "recipient_bounced" || row.error_code === "thread_closed"
            ? `${noun} cancelled, the thread is closed`
            : `${noun} skipped`;
    events.push(event("outreach", row, "cancelled", row.updated_at, label));
  }
  return events.filter((e): e is ActivityEvent => e !== null);
}

export function applicationEvents(row: ApplicationActivityRow): ActivityEvent[] {
  const events = [
    event("application", row, "preparing", row.created_at, "Application preparation started"),
    event("application", row, "approved", row.docs_approved_at, "Documents approved"),
    event("application", row, "applied", row.applied_at, "Marked as applied", "success"),
  ];
  if (row.status === "ready_for_review") {
    events.push(event("application", row, "ready", row.updated_at, "Application ready to review"));
  }
  if (row.status === "failed") {
    events.push(
      event("application", row, "failed", row.updated_at, "Application could not be prepared", "danger"),
    );
  }
  if (row.status === "cancelled") {
    events.push(event("application", row, "cancelled", row.updated_at, "Application cancelled"));
  }
  return events.filter((e): e is ActivityEvent => e !== null);
}

/** Newest first, at most `limit` events. */
export function buildActivity(
  outreach: OutreachActivityRow[],
  applications: ApplicationActivityRow[],
  limit: number,
): ActivityEvent[] {
  return [...outreach.flatMap(outreachEvents), ...applications.flatMap(applicationEvents)]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key))
    .slice(0, limit);
}
