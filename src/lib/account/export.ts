/**
 * "Export my data" (task T26, appflow.md 13, PRD SET-03). Pure: the service reads the rows under the user's
 * own session (RLS) and passes them in. Secrets never appear: the Gmail token column is not granted to
 * users, opt-out tokens and webhook events are not user data, and Stripe ids stay out of the subscription.
 */

export interface ExportTable {
  /** Key in the export file. */
  key: string;
  table: string;
  /** PostgREST select; embeds add the job or contact the row refers to. */
  select: string;
  /** Column holding the user id. */
  owner: string;
  /** Stable order for paging. */
  order: string[];
  /** One row (profile, settings) rather than a list. */
  single?: boolean;
}

export const EXPORT_TABLES: ExportTable[] = [
  {
    key: "profile",
    table: "profiles",
    select: "email,full_name,plan,onboarding_completed,theme_preference,created_at,updated_at",
    owner: "id",
    order: ["id"],
    single: true,
  },
  {
    key: "jobPreferences",
    table: "candidate_profiles",
    select: "*",
    owner: "user_id",
    order: ["user_id"],
    single: true,
  },
  { key: "resumes", table: "resumes", select: "*", owner: "user_id", order: ["created_at", "id"] },
  {
    key: "linkedinImports",
    table: "linkedin_imports",
    select: "*",
    owner: "user_id",
    order: ["created_at", "id"],
  },
  { key: "atsChecks", table: "ats_checks", select: "*", owner: "user_id", order: ["created_at", "id"] },
  {
    key: "jobMatches",
    table: "job_matches",
    select: "job_id,score,state,matched_at,job:jobs(title,company_name,location,apply_url,source,posted_at)",
    owner: "user_id",
    order: ["matched_at", "job_id"],
  },
  {
    key: "leadMatches",
    table: "lead_matches",
    select:
      "lead_id,score,reasons,state,matched_at,lead:company_leads(signal_kind,signal_date,signal_summary,source_url,company:companies(name,domain))",
    owner: "user_id",
    order: ["matched_at", "lead_id"],
  },
  {
    key: "notificationPreferences",
    table: "notification_preferences",
    select: "digest_enabled,digest_last_sent_at,updated_at",
    owner: "user_id",
    order: ["updated_at"],
  },
  {
    key: "writingRules",
    table: "user_writing_rules",
    select: "id,kind,text,created_at,updated_at",
    owner: "user_id",
    order: ["created_at", "id"],
  },
  {
    key: "targetCompanies",
    table: "user_target_companies",
    select: "id,input,domain,name,status,checked_at,created_at",
    owner: "user_id",
    order: ["created_at", "id"],
  },
  {
    key: "jobSearchRuns",
    table: "job_search_runs",
    select: "*",
    owner: "user_id",
    order: ["created_at", "id"],
  },
  {
    key: "directApplications",
    table: "direct_applications",
    select: "*,job:jobs(title,company_name,apply_url)",
    owner: "user_id",
    order: ["created_at", "id"],
  },
  {
    key: "outreachEmails",
    table: "outreach_messages",
    select:
      "id,job_id,lead_id,contact_id,type,parent_message_id,followup_step,subject,body,status,approved_at,scheduled_for,sent_at,replied_at,bounced_at,error_code,created_at,updated_at,job:jobs(title,company_name),lead:company_leads(signal_summary,signal_date,company:companies(name)),contact:contacts(full_name,title,email)",
    owner: "user_id",
    order: ["created_at", "id"],
  },
  {
    key: "gmailConnection",
    table: "gmail_connections",
    select: "google_email,scopes,connected_at,revoked_at",
    owner: "user_id",
    order: ["user_id"],
    single: true,
  },
  {
    key: "doNotContact",
    table: "user_do_not_contact",
    select: "email,created_at",
    owner: "user_id",
    order: ["email"],
  },
  {
    key: "subscription",
    table: "subscriptions",
    select: "plan,status,current_period_end,created_at,updated_at",
    owner: "user_id",
    order: ["user_id"],
    single: true,
  },
  {
    key: "usage",
    table: "usage_counters",
    select: "metric,period_start,count",
    owner: "user_id",
    order: ["period_start", "metric"],
  },
  {
    key: "notifications",
    table: "notifications",
    select: "type,title,body,link,read_at,created_at",
    owner: "user_id",
    order: ["created_at", "id"],
  },
];

export interface ExportFile {
  /** Where it came from in the export, for example "resumes[0].file_path". */
  field: string;
  path: string;
}

/** Storage paths the export links to: uploads and generated PDFs, only inside the user's own folder. */
export function filePathsOf(data: Record<string, unknown>, userId: string): ExportFile[] {
  const files: ExportFile[] = [];
  const add = (field: string, value: unknown) => {
    if (typeof value === "string" && value.startsWith(`${userId}/`)) files.push({ field, path: value });
  };
  const rows = (key: string) => (Array.isArray(data[key]) ? (data[key] as Record<string, unknown>[]) : []);
  rows("resumes").forEach((r, i) => add(`resumes[${i}].file_path`, r.file_path));
  rows("linkedinImports").forEach((r, i) => add(`linkedinImports[${i}].file_path`, r.file_path));
  rows("directApplications").forEach((r, i) => {
    add(`directApplications[${i}].pdf_resume_path`, r.pdf_resume_path);
    add(`directApplications[${i}].pdf_cover_letter_path`, r.pdf_cover_letter_path);
  });
  return files;
}

export interface UserExport {
  format: "doorstep-export";
  version: 1;
  exportedAt: string;
  notes: string[];
  files: Array<ExportFile & { url: string | null }>;
  data: Record<string, unknown>;
}

export function buildExport(
  data: Record<string, unknown>,
  files: Array<ExportFile & { url: string | null }>,
  now: Date,
  linkHours: number,
): UserExport {
  return {
    format: "doorstep-export",
    version: 1,
    exportedAt: now.toISOString(),
    notes: [
      `File links work for ${linkHours} hours. Download the files you want to keep before then.`,
      "Job listings and contact details are included as they relate to your matches, applications and emails.",
    ],
    files,
    data,
  };
}

export function exportFileName(now: Date): string {
  return `doorstep-export-${now.toISOString().slice(0, 10)}.json`;
}
