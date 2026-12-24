import "server-only";
import { OUTREACH } from "@/config/constants";
import { getPlan } from "@/config/plans";
import { getLLM, type LLMProvider } from "@/lib/ai";
import type { StructuredProfile } from "@/lib/ai/schemas/profile";
import { parseFlags, type ReviewFlags } from "@/lib/applications/review";
import { selectContact } from "@/lib/contacts/select";
import { sha256Hex } from "@/lib/jobs-sources/normalize";
import { pickLeadContact } from "@/lib/leads/contact";
import { signalLine } from "@/lib/leads/score";
import { toStructuredProfile } from "@/lib/documents/resume-structure";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  OUTREACH_ERRORS,
  OUTREACH_STATUS_FILTERS,
  generateDraft,
  type DraftEdits,
  type OutreachStatus,
} from "@/lib/outreach/draft";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { EmailStatus } from "@/types/domain";
import { getGmailConnection } from "@/server/services/gmail";
import { prepareResumeAttachment } from "@/server/services/resume-attachment";
import { consumeUsage, refundUsage } from "@/server/services/usage";
import type { WritingRule } from "@/lib/ai/prompts/outreach-draft";

/**
 * Outreach drafts (task T21, appflow.md 10). "Write email" picks the best valid contact, counts one draft
 * against the plan and asks the AI for a short email; the user edits it and approves it, one email at a
 * time. Nothing is sent here: sending is the send-outreach Edge Function (task T22).
 */

function toAppError(message: string | undefined, event: string, code?: string): AppError {
  const known = message ? OUTREACH_ERRORS[message] : undefined;
  if (known) return new AppError(known[0], known[1]);
  logger.error(event, { code });
  return new AppError("INTERNAL", "That did not work. Try again in a moment.");
}

type JoinedJob<T> = T | T[] | null;
const one = <T>(value: JoinedJob<T>): T | null => (Array.isArray(value) ? (value[0] ?? null) : value);

async function openDraftFor(userId: string, jobId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("outreach_messages")
    .select("id")
    .eq("user_id", userId)
    .eq("job_id", jobId)
    .eq("type", "initial")
    .neq("status", "cancelled")
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("outreach.read_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your emails could not be loaded. Try again in a moment.");
  }
  return (data as { id: string } | null)?.id ?? null;
}

interface SourceProfile {
  text: string;
  profile: StructuredProfile;
}

async function draftInputs(userId: string): Promise<{
  name: string;
  resume: SourceProfile | null;
  linkedin: SourceProfile | null;
  rules: WritingRule[];
  attachResume: boolean;
}> {
  const supabase = await createClient();
  const [resume, linkedin, profile, rules, settings] = await Promise.all([
    supabase
      .from("resumes")
      .select("parsed_text,structured")
      .eq("user_id", userId)
      .order("is_primary", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("linkedin_imports")
      .select("parsed_text,structured")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("imported_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
    supabase.from("user_writing_rules").select("kind,text").eq("user_id", userId),
    supabase.from("candidate_profiles").select("attach_resume").eq("user_id", userId).maybeSingle(),
  ]);
  if (resume.error || linkedin.error) {
    logger.error("outreach.inputs_failed", { code: (resume.error ?? linkedin.error)?.code });
    throw new AppError("INTERNAL", "Your profile could not be loaded. Try again in a moment.");
  }
  const toSource = (row: unknown): SourceProfile | null => {
    const r = row as { parsed_text?: string | null; structured?: unknown } | null;
    return r ? { text: r.parsed_text ?? "", profile: toStructuredProfile(r.structured) } : null;
  };
  const resumeSource = toSource(resume.data);
  const fullName = (profile.data as { full_name?: string | null } | null)?.full_name ?? "";
  return {
    name: resumeSource?.profile.contact.name || fullName,
    resume: resumeSource,
    linkedin: toSource(linkedin.data),
    rules: (rules.data ?? []) as WritingRule[],
    attachResume: (settings.data as { attach_resume?: boolean } | null)?.attach_resume === true,
  };
}

/** A new first email follows the resume-attachment setting at the time it is written (T41). */
async function markAttachment(id: string, attach: boolean): Promise<void> {
  if (!attach) return;
  const { error } = await createAdminClient()
    .from("outreach_messages")
    .update({ attach_resume: true })
    .eq("id", id)
    .eq("status", "draft");
  if (error) logger.error("outreach.attach_mark_failed", { code: error.code });
}

/**
 * "Write email" on an Outreach job. An open email for the job is returned as it is (nothing counted).
 * Otherwise: best valid contact, one draft counted, AI draft, honesty check, saved as a draft. The use is
 * refunded when the draft cannot be made.
 */
export async function createOutreachDraft(
  userId: string,
  jobId: string,
  opts: { llm?: LLMProvider } = {},
): Promise<{ id: string }> {
  const existing = await openDraftFor(userId, jobId);
  if (existing) return { id: existing };

  const supabase = await createClient();
  const { data: jobRow, error: jobError } = await supabase
    .from("jobs")
    .select("id,title,company_name,company_id,description,route,is_active")
    .eq("id", jobId)
    .maybeSingle();
  if (jobError) {
    logger.error("outreach.job_failed", { code: jobError.code });
    throw new AppError("INTERNAL", "This job could not be loaded. Try again in a moment.");
  }
  const job = jobRow as {
    title: string;
    company_name: string;
    company_id: string | null;
    description: string | null;
    route: string;
    is_active: boolean;
  } | null;
  if (!job || !job.is_active) throw new AppError("NOT_FOUND", "This job is no longer listed.");
  if (job.route !== "outreach" || !job.company_id) {
    throw new AppError("CONFLICT", "This job is not set up for Outreach.");
  }

  const { data: contactRows } = await supabase
    .from("contacts")
    .select("id,email,email_status,full_name,title,found_at")
    .eq("company_id", job.company_id)
    .eq("email_status", "valid")
    .limit(50);
  const rows = (contactRows ?? []) as Array<{
    id: string;
    email: string;
    email_status: EmailStatus;
    full_name: string | null;
    title: string | null;
    found_at: string | null;
  }>;
  // Never pick an address that opted out (suppression_list is readable by the service role only).
  const emails = rows.map((c) => c.email.toLowerCase());
  const { data: suppressedRows } = emails.length
    ? await createAdminClient().from("suppression_list").select("email").in("email", emails)
    : { data: [] };
  const suppressed = new Set(((suppressedRows ?? []) as Array<{ email: string }>).map((s) => s.email));
  const contact = selectContact(
    rows
      .filter((c) => !suppressed.has(c.email.toLowerCase()))
      .map((c) => ({
        id: c.id,
        email: c.email,
        emailStatus: c.email_status,
        fullName: c.full_name,
        title: c.title,
        foundAt: c.found_at,
      })),
    { title: job.title },
  );
  if (!contact)
    throw new AppError("NOT_FOUND", "No verified contact is available for this company right now.");

  const inputs = await draftInputs(userId);
  if (!inputs.resume) throw new AppError("VALIDATION", "Upload your resume in Profile first.");
  const llm = opts.llm ?? getLLM();

  await consumeUsage(
    userId,
    "drafts_generated",
    (plan) =>
      `You have used all ${plan.limits.drafts_generated} email drafts on the ${plan.name} plan this month.`,
  );
  let draft;
  try {
    draft = await generateDraft(llm, {
      candidateName: inputs.name,
      resume: inputs.resume,
      linkedin: inputs.linkedin,
      job: { title: job.title, company: job.company_name, description: job.description ?? "" },
      contact: { name: contact.fullName ?? "", title: contact.title ?? "" },
      rules: inputs.rules,
      resumeAttached: inputs.attachResume,
    });
  } catch (error) {
    await refundUsage(userId, "drafts_generated");
    if (error instanceof AppError && error.code === "VALIDATION") throw error;
    logger.error("outreach.draft_failed", { code: error instanceof AppError ? error.code : "unknown" });
    throw new AppError("AI_FAILED", "The AI could not write this email this time. Try again.");
  }

  const { data, error } = await createAdminClient().rpc("create_outreach_draft", {
    p_user_id: userId,
    p_job_id: jobId,
    p_contact_id: contact.id,
    p_subject: draft.subject,
    p_body: draft.body,
    p_ai_flags: draft.flags,
  });
  if (error || !data) {
    await refundUsage(userId, "drafts_generated");
    if (error?.message === "draft_exists") {
      const id = await openDraftFor(userId, jobId);
      if (id) return { id };
    }
    throw toAppError(error?.message, "outreach.create_failed", error?.code);
  }
  logger.info("outreach.drafted", { flags: draft.flags.items.length });
  const id = (data as { id: string }).id;
  await markAttachment(id, inputs.attachResume);
  return { id };
}

async function openLeadDraftFor(userId: string, leadId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("outreach_messages")
    .select("id")
    .eq("user_id", userId)
    .eq("lead_id", leadId)
    .eq("type", "initial")
    .neq("status", "cancelled")
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("outreach.read_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your emails could not be loaded. Try again in a moment.");
  }
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * "Write email" on a company lead (T37, D-058). As for a job, but the email opens with the lead's dated
 * signal, and it counts one startup lead as well as one draft (both given back when it cannot be made).
 * The contact: valid, not opted out, not blocked by this user, and not written to by many job seekers lately
 * (recipient_load, read by the service role as hashes only).
 */
export async function createLeadOutreachDraft(
  userId: string,
  leadId: string,
  opts: { llm?: LLMProvider } = {},
): Promise<{ id: string }> {
  const existing = await openLeadDraftFor(userId, leadId);
  if (existing) return { id: existing };

  const supabase = await createClient();
  const { data: leadRow, error: leadError } = await supabase
    .from("company_leads")
    .select("id,company_id,signal_summary,signal_date,description,is_active,company:companies(name)")
    .eq("id", leadId)
    .maybeSingle();
  if (leadError) {
    logger.error("outreach.lead_failed", { code: leadError.code });
    throw new AppError("INTERNAL", "This company could not be loaded. Try again in a moment.");
  }
  const lead = leadRow as unknown as {
    company_id: string;
    signal_summary: string;
    signal_date: string;
    description: string | null;
    is_active: boolean;
    company: JoinedJob<{ name: string }>;
  } | null;
  if (!lead || !lead.is_active) throw new AppError("NOT_FOUND", "This company is no longer listed.");
  const companyName = one(lead.company)?.name ?? "";

  const admin = createAdminClient();
  const [{ data: contactRows }, { data: candidate }] = await Promise.all([
    admin
      .from("contacts")
      .select("id,email,email_status,full_name,title,found_at,role_kind")
      .eq("company_id", lead.company_id)
      .eq("email_status", "valid")
      .limit(50),
    supabase.from("candidate_profiles").select("target_roles").eq("user_id", userId).maybeSingle(),
  ]);
  const rows = (contactRows ?? []) as Array<{
    id: string;
    email: string;
    email_status: EmailStatus;
    full_name: string | null;
    title: string | null;
    found_at: string | null;
    role_kind: string | null;
  }>;
  const emails = rows.map((c) => c.email.toLowerCase());
  const hashes = await Promise.all(emails.map((e) => sha256Hex(e.trim())));
  const [suppressedRows, blockedRows, loadRows] = emails.length
    ? await Promise.all([
        admin.from("suppression_list").select("email").in("email", emails),
        admin.from("user_do_not_contact").select("email").eq("user_id", userId).in("email", emails),
        admin.rpc("recipient_loads", { p_hashes: hashes }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const blocked = new Set(
    [
      ...((suppressedRows.data ?? []) as Array<{ email: string }>),
      ...((blockedRows.data ?? []) as Array<{ email: string }>),
    ].map((r) => r.email),
  );
  const loads = new Map(
    ((loadRows.data ?? []) as Array<{ email_hash: string; sends_30d: number }>).map((r) => [
      r.email_hash,
      Number(r.sends_30d) || 0,
    ]),
  );
  const targetRoles = ((candidate as { target_roles?: string[] } | null)?.target_roles ?? []).filter(Boolean);
  const contact = pickLeadContact(
    rows
      .map((c, i) => ({
        id: c.id,
        email: c.email,
        emailStatus: c.email_status,
        fullName: c.full_name,
        title: c.title,
        foundAt: c.found_at,
        roleKind: c.role_kind,
        load: loads.get(hashes[i] ?? "") ?? 0,
      }))
      .filter((c) => !blocked.has(c.email.toLowerCase())),
    targetRoles[0] ?? "",
  );
  if (!contact) {
    throw new AppError(
      "NOT_FOUND",
      "No verified contact who is free to hear from you is available right now.",
    );
  }

  const inputs = await draftInputs(userId);
  if (!inputs.resume) throw new AppError("VALIDATION", "Upload your resume in Profile first.");
  const llm = opts.llm ?? getLLM();

  await consumeUsage(
    userId,
    "leads_unlocked",
    (plan) =>
      `You have used all ${plan.limits.leads_unlocked} startup leads on the ${plan.name} plan this month.`,
  );
  try {
    await consumeUsage(
      userId,
      "drafts_generated",
      (plan) =>
        `You have used all ${plan.limits.drafts_generated} email drafts on the ${plan.name} plan this month.`,
    );
  } catch (error) {
    await refundUsage(userId, "leads_unlocked");
    throw error;
  }
  const refundBoth = async () => {
    await refundUsage(userId, "drafts_generated");
    await refundUsage(userId, "leads_unlocked");
  };

  let draft;
  try {
    draft = await generateDraft(llm, {
      candidateName: inputs.name,
      resume: inputs.resume,
      linkedin: inputs.linkedin,
      job: { title: "", company: companyName, description: lead.description ?? "" },
      contact: { name: contact.fullName ?? "", title: contact.title ?? "" },
      lead: { signal: signalLine(lead.signal_summary, lead.signal_date), targetRoles },
      rules: inputs.rules,
      resumeAttached: inputs.attachResume,
    });
  } catch (error) {
    await refundBoth();
    if (error instanceof AppError && error.code === "VALIDATION") throw error;
    logger.error("outreach.draft_failed", { code: error instanceof AppError ? error.code : "unknown" });
    throw new AppError("AI_FAILED", "The AI could not write this email this time. Try again.");
  }

  const { data, error } = await admin.rpc("create_lead_outreach_draft", {
    p_user_id: userId,
    p_lead_id: leadId,
    p_contact_id: contact.id,
    p_subject: draft.subject,
    p_body: draft.body,
    p_ai_flags: draft.flags,
  });
  if (error || !data) {
    await refundBoth();
    if (error?.message === "draft_exists") {
      const id = await openLeadDraftFor(userId, leadId);
      if (id) return { id };
    }
    throw toAppError(error?.message, "outreach.lead_create_failed", error?.code);
  }
  logger.info("outreach.lead_drafted", { flags: draft.flags.items.length });
  const id = (data as { id: string }).id;
  await markAttachment(id, inputs.attachResume);
  return { id };
}

export interface OutreachListItem {
  id: string;
  status: OutreachStatus;
  /** 0 for a first email, 1 or 2 for a follow-up (T39). */
  followupStep: number;
  replied: boolean;
  bounced: boolean;
  subject: string;
  updatedAt: string;
  scheduledFor: string | null;
  sentAt: string | null;
  jobTitle: string;
  company: string;
  contactName: string;
}

export type OutreachCounts = Record<OutreachStatus, number> & { all: number; replied: number };

/** `filter` is a status, "replied" (first emails the user marked as replied, T39) or null for all. */
export async function listOutreach(
  filter: OutreachStatus | "replied" | null,
): Promise<{ items: OutreachListItem[]; counts: OutreachCounts }> {
  const supabase = await createClient();
  let query = supabase
    .from("outreach_messages")
    .select(
      "id,status,subject,updated_at,scheduled_for,sent_at,followup_step,replied_at,bounced_at,lead_id," +
        "job:jobs(title,company_name),lead:company_leads(company:companies(name)),contact:contacts(full_name)",
    )
    .order("updated_at", { ascending: false })
    .limit(200);
  if (filter === "replied") query = query.eq("type", "initial").not("replied_at", "is", null);
  else if (filter) query = query.eq("status", filter);
  const [list, statuses] = await Promise.all([
    query,
    supabase.from("outreach_messages").select("status,type,replied_at").limit(2000),
  ]);
  if (list.error || statuses.error) {
    logger.error("outreach.list_failed", { code: (list.error ?? statuses.error)?.code });
    throw new AppError("INTERNAL", "Your emails could not be loaded. Try again in a moment.");
  }
  const counts = Object.fromEntries([
    ["all", 0],
    ["replied", 0],
    ...OUTREACH_STATUS_FILTERS.map((s) => [s, 0]),
  ]) as OutreachCounts;
  for (const row of (statuses.data ?? []) as Array<{
    status: OutreachStatus;
    type: string;
    replied_at: string | null;
  }>) {
    counts.all++;
    if (row.status in counts) counts[row.status]++;
    if (row.type === "initial" && row.replied_at) counts.replied++;
  }
  const items = (
    (list.data ?? []) as unknown as Array<{
      id: string;
      status: OutreachStatus;
      subject: string;
      updated_at: string;
      scheduled_for: string | null;
      sent_at: string | null;
      followup_step: number | null;
      replied_at: string | null;
      bounced_at: string | null;
      lead_id: string | null;
      job: JoinedJob<{ title: string; company_name: string }>;
      lead: JoinedJob<{ company: JoinedJob<{ name: string }> }>;
      contact: JoinedJob<{ full_name: string | null }>;
    }>
  ).map((r) => ({
    id: r.id,
    status: r.status,
    followupStep: r.followup_step ?? 0,
    replied: Boolean(r.replied_at),
    bounced: Boolean(r.bounced_at),
    subject: r.subject,
    updatedAt: r.updated_at,
    scheduledFor: r.scheduled_for,
    sentAt: r.sent_at,
    jobTitle: r.lead_id ? "No job posted" : (one(r.job)?.title ?? "Job"),
    company: one(r.job)?.company_name ?? one(one(r.lead)?.company ?? null)?.name ?? "",
    contactName: one(r.contact)?.full_name ?? "",
  }));
  return { items, counts };
}

export interface OutreachDraftView {
  id: string;
  status: OutreachStatus;
  followupStep: number;
  /** The first email of the thread when this is a follow-up. */
  parentId: string | null;
  repliedAt: string | null;
  bouncedAt: string | null;
  subject: string;
  body: string;
  scheduledFor: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  errorCode: string | null;
  flags: ReviewFlags;
  /** The email carries the user's resume as a PDF (T41). */
  attachResume: boolean;
  /** id is null for an email to a company lead (T37). */
  job: { id: string | null; title: string; company: string };
  lead: { signal: string; sourceUrl: string } | null;
  contact: { name: string; title: string; email: string; emailStatus: EmailStatus; foundFrom: string | null };
  gmail: { connected: boolean; address: string | null };
  sending: { allowed: boolean; dailyCap: number; planName: string };
}

/** One email for the editor: the message, its job and contact, the Gmail connection and the sending cap. */
export async function getOutreachDraft(userId: string, id: string): Promise<OutreachDraftView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("outreach_messages")
    .select(
      "id,status,subject,body,scheduled_for,approved_at,sent_at,error_code,ai_flags,job_id,lead_id," +
        "lead:company_leads(signal_summary,signal_date,source_url,company:companies(name))," +
        "followup_step,parent_message_id,replied_at,bounced_at,attach_resume,type," +
        "job:jobs(title,company_name),contact:contacts(full_name,title,email,email_status,found_from)",
    )
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    logger.error("outreach.draft_read_failed", { code: error.code });
    throw new AppError("INTERNAL", "This email could not be loaded. Try again in a moment.");
  }
  if (!data) return null;
  const row = data as unknown as {
    id: string;
    status: OutreachStatus;
    subject: string;
    body: string;
    scheduled_for: string | null;
    approved_at: string | null;
    sent_at: string | null;
    error_code: string | null;
    ai_flags: unknown;
    job_id: string | null;
    lead_id: string | null;
    lead: JoinedJob<{
      signal_summary: string;
      signal_date: string;
      source_url: string;
      company: JoinedJob<{ name: string }>;
    }>;
    followup_step: number | null;
    parent_message_id: string | null;
    replied_at: string | null;
    bounced_at: string | null;
    attach_resume: boolean | null;
    type: string | null;
    job: JoinedJob<{ title: string; company_name: string }>;
    contact: JoinedJob<{
      full_name: string | null;
      title: string | null;
      email: string;
      email_status: EmailStatus;
      found_from: string | null;
    }>;
  };
  const [gmail, sending] = await Promise.all([getGmailConnection(userId), sendingAllowance(userId)]);
  const job = one(row.job);
  const lead = one(row.lead);
  const contact = one(row.contact);
  return {
    id: row.id,
    status: row.status,
    followupStep: row.followup_step ?? 0,
    attachResume: row.attach_resume === true && row.type !== "followup",
    parentId: row.parent_message_id,
    repliedAt: row.replied_at,
    bouncedAt: row.bounced_at,
    subject: row.subject,
    body: row.body,
    scheduledFor: row.scheduled_for,
    approvedAt: row.approved_at,
    sentAt: row.sent_at,
    errorCode: row.error_code,
    flags: parseFlags(row.ai_flags),
    job: {
      id: row.job_id,
      title: row.lead_id ? "No job posted" : (job?.title ?? "Job"),
      company: job?.company_name ?? one(lead?.company ?? null)?.name ?? "",
    },
    lead: lead
      ? { signal: signalLine(lead.signal_summary, lead.signal_date), sourceUrl: lead.source_url }
      : null,
    contact: {
      name: contact?.full_name ?? "",
      title: contact?.title ?? "",
      email: contact?.email ?? "",
      emailStatus: contact?.email_status ?? "unknown",
      foundFrom: contact?.found_from ?? null,
    },
    gmail: { connected: Boolean(gmail && !gmail.revokedAt), address: gmail?.googleEmail ?? null },
    sending,
  };
}

/** The user's daily cap: their own setting, never above their plan's cap. Zero means no sending. */
async function sendingAllowance(
  userId: string,
): Promise<{ allowed: boolean; dailyCap: number; planName: string }> {
  const supabase = await createClient();
  const [profile, candidate] = await Promise.all([
    supabase.from("profiles").select("plan").eq("id", userId).maybeSingle(),
    supabase.from("candidate_profiles").select("daily_send_cap").eq("user_id", userId).maybeSingle(),
  ]);
  const plan = getPlan((profile.data as { plan?: string } | null)?.plan);
  const own =
    (candidate.data as { daily_send_cap?: number } | null)?.daily_send_cap ?? OUTREACH.defaultDailySendCap;
  const dailyCap = Math.max(0, Math.min(own, plan.maxDailySendCap));
  const monthly = plan.limits.outreach_sent;
  return { allowed: dailyCap > 0 && monthly !== 0, dailyCap, planName: plan.name };
}

/** Saves the user's subject and body (only while a draft; the database checks it too). */
export async function saveOutreachDraft(userId: string, id: string, edits: DraftEdits): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("outreach_messages")
    .update({ subject: edits.subject, body: edits.body })
    .eq("user_id", userId)
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) {
    logger.error("outreach.save_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your changes could not be saved. Try again in a moment.");
  }
  if (!data || data.length === 0) throw new AppError("CONFLICT", "This email can no longer be edited.");
}

/**
 * The user approves this one email. Checks Gmail and the plan's sending allowance here for a clear message;
 * approve_outreach checks the contact, the do-not-contact lists and Gmail again and picks the send slot.
 */
export async function approveOutreach(userId: string, id: string): Promise<{ scheduledFor: string | null }> {
  const [gmail, sending] = await Promise.all([getGmailConnection(userId), sendingAllowance(userId)]);
  if (!gmail || gmail.revokedAt) {
    throw new AppError("GMAIL_NOT_CONNECTED", "Connect Gmail in Settings before approving emails.");
  }
  if (!sending.allowed) {
    throw new AppError(
      "PLAN_LIMIT",
      `Sending email is not included in the ${sending.planName} plan. Upgrade in Billing to send approved emails.`,
    );
  }
  // A first email marked to carry the resume stores its PDF now; send-outreach attaches that file (T41).
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("outreach_messages")
    .select("type,status,attach_resume")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  const message = row as { type: string; status: string; attach_resume: boolean } | null;
  if (message && message.status === "draft" && message.type === "initial" && message.attach_resume) {
    const file = await prepareResumeAttachment(userId);
    const stored = await admin.rpc("set_outreach_attachment", {
      p_user_id: userId,
      p_id: id,
      p_path: file.path,
      p_name: file.name,
      p_bytes: file.bytes,
    });
    if (stored.error || stored.data !== true) {
      logger.error("outreach.attach_store_failed", { code: stored.error?.code });
      throw new AppError("INTERNAL", "Your resume could not be attached. Try again in a moment.");
    }
  }

  const { data, error } = await admin.rpc("approve_outreach", {
    p_user_id: userId,
    p_message_id: id,
    p_daily_cap: sending.dailyCap,
    p_min_spacing_minutes: OUTREACH.minSpacingMinutes,
    p_window_start_hour: OUTREACH.sendWindowStartHourUtc,
  });
  if (error || !data) throw toAppError(error?.message, "outreach.approve_failed", error?.code);
  logger.info("outreach.approved");
  return { scheduledFor: (data as { scheduled_for: string | null }).scheduled_for };
}

async function transition(
  fn: "unapprove_outreach" | "skip_outreach" | "retry_outreach",
  userId: string,
  id: string,
) {
  const { error } = await createAdminClient().rpc(fn, { p_user_id: userId, p_id: id });
  if (error) throw toAppError(error.message, "outreach.transition_failed", error.code);
}

/** Back to draft to edit before sending starts. */
export const unapproveOutreach = (userId: string, id: string) => transition("unapprove_outreach", userId, id);

/** Skip a draft or cancel an approved email before sending starts. */
export const skipOutreach = (userId: string, id: string) => transition("skip_outreach", userId, id);

/** The user retries a failed email: it goes back to draft and must be approved again (never automatic). */
export const retryOutreach = (userId: string, id: string) => transition("retry_outreach", userId, id);

/**
 * The user marks that the recipient replied (T39). Doorstep cannot read the inbox (gmail.send only), so this
 * is the user's own record. Any follow-up not yet sent in the thread is cancelled.
 */
export async function markOutreachReplied(userId: string, id: string): Promise<void> {
  const { error } = await createAdminClient().rpc("mark_outreach_replied", { p_user_id: userId, p_id: id });
  if (error) throw toAppError(error.message, "outreach.mark_replied_failed", error.code);
  logger.info("outreach.marked_replied");
}

/**
 * The user marks that the email bounced (T39): the address goes on the suppression list, the contact is
 * marked invalid, follow-ups are cancelled and the company is looked up again when no valid contact is left.
 */
export async function markOutreachBounced(userId: string, id: string): Promise<void> {
  const { error } = await createAdminClient().rpc("mark_outreach_bounced", { p_user_id: userId, p_id: id });
  if (error) throw toAppError(error.message, "outreach.mark_bounced_failed", error.code);
  logger.info("outreach.marked_bounced");
}

/** Whether Doorstep writes follow-up drafts for this user (Settings, T39). On unless they turned it off. */
export async function getFollowupsEnabled(userId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("candidate_profiles")
    .select("followups_enabled")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as { followups_enabled?: boolean } | null)?.followups_enabled ?? true;
}

export async function setFollowupsEnabled(userId: string, enabled: boolean): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("candidate_profiles")
    .update({ followups_enabled: enabled })
    .eq("user_id", userId)
    .select("user_id");
  if (error) {
    logger.error("outreach.followups_setting_failed", { code: error.code });
    throw new AppError("INTERNAL", "Your setting could not be saved. Try again in a moment.");
  }
  if (!data || data.length === 0) {
    throw new AppError("CONFLICT", "Finish setting up your profile first, then change this setting.");
  }
}
