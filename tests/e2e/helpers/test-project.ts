import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { E2EProject } from "./env";

// Service-role helpers for the signed-in flows. They only ever touch the test project from env.ts,
// and every row they make belongs to a throwaway user or a company named "E2E ...", removed in cleanup().

export interface SeededUser {
  id: string;
  email: string;
  password: string;
}

export interface SeededJobs {
  companyId: string;
  outreachJobId: string;
  applyJobId: string;
  otherJobId: string;
  contactId: string;
}

export class TestProject {
  readonly admin: SupabaseClient;
  private readonly userIds: string[] = [];
  private readonly companyIds: string[] = [];

  constructor(readonly project: E2EProject) {
    this.admin = createClient(project.supabaseUrl, project.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  /** A confirmed user with a random address on the reserved .test domain. */
  async createUser(opts: { fullName?: string; onboarded?: boolean } = {}): Promise<SeededUser> {
    const email = `e2e-${randomUUID()}@doorstep.test`;
    const password = `E2e-${randomUUID()}`;
    const { data, error } = await this.admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: opts.fullName ?? "E2E User" },
    });
    if (error || !data.user) throw new Error(`createUser failed: ${error?.message ?? "no user"}`);
    this.userIds.push(data.user.id);
    if (opts.onboarded) await this.completeOnboarding(data.user.id);
    return { id: data.user.id, email, password };
  }

  /** Registers a user made through the sign-up form so cleanup() removes it. */
  async trackUserByEmail(email: string): Promise<void> {
    const { data, error } = await this.admin.from("profiles").select("id").eq("email", email).maybeSingle();
    if (error) throw new Error(`trackUserByEmail failed: ${error.message}`);
    if (data?.id) this.userIds.push(data.id as string);
  }

  /** Preferences, a parsed resume and the onboarding flag, as if the user finished onboarding. */
  async completeOnboarding(userId: string): Promise<void> {
    await this.must(
      this.admin
        .from("candidate_profiles")
        .update({
          target_roles: ["Data Analyst"],
          target_locations: ["Remote"],
          experience_level: "entry",
        })
        .eq("user_id", userId),
    );
    await this.must(
      this.admin.from("resumes").insert({
        user_id: userId,
        file_path: `${userId}/e2e-resume.pdf`,
        original_filename: "e2e-resume.pdf",
        mime_type: "application/pdf",
        parsed_text:
          "E2E User. Data Analyst. Skills: SQL, Python, dashboards. " +
          "Experience: Analyst at Example Co, 2023 to 2025, built weekly reporting in SQL.",
      }),
    );
    await this.must(this.admin.from("profiles").update({ onboarding_completed: true }).eq("id", userId));
  }

  /** One company with a valid contact, an Outreach job, an Apply job and a third job, all matched to the user. */
  async seedJobs(userId: string): Promise<SeededJobs> {
    const tag = randomUUID().slice(0, 8);
    const company = await this.mustRow(
      this.admin
        .from("companies")
        .insert({ name: `E2E Company ${tag}`, domain: `e2e-${tag}.test` })
        .select("id")
        .single(),
    );
    const companyId = company.id;
    this.companyIds.push(companyId);

    const contact = await this.mustRow(
      this.admin
        .from("contacts")
        .insert({
          company_id: companyId,
          full_name: "Test Contact",
          email: `contact-${tag}@e2e-${tag}.test`,
          email_status: "valid",
          source: "mock",
        })
        .select("id")
        .single(),
    );

    const job = async (title: string, route: "outreach" | "direct_apply") => {
      const row = await this.mustRow(
        this.admin
          .from("jobs")
          .insert({
            source: "e2e",
            source_kind: "api",
            source_job_id: `${tag}-${title}`,
            company_id: companyId,
            company_name: `E2E Company ${tag}`,
            title,
            description: `${title} role. Work with SQL and Python on reporting.`,
            apply_url: `https://e2e-${tag}.test/jobs/${encodeURIComponent(title)}`,
            dedupe_hash: `e2e-${tag}-${title}`,
            route,
          })
          .select("id")
          .single(),
      );
      const jobId = row.id;
      await this.must(this.admin.from("job_matches").insert({ user_id: userId, job_id: jobId, score: 80 }));
      return jobId;
    };

    return {
      companyId,
      contactId: contact.id,
      outreachJobId: await job(`E2E Outreach Analyst ${tag}`, "outreach"),
      applyJobId: await job(`E2E Apply Analyst ${tag}`, "direct_apply"),
      otherJobId: await job(`E2E Marketing Lead ${tag}`, "direct_apply"),
    };
  }

  /** A Gmail connection row so approval is allowed. The token is not real; sends use a fake sender. */
  async connectFakeGmail(userId: string): Promise<void> {
    await this.must(
      this.admin.from("gmail_connections").insert({
        user_id: userId,
        google_email: `sender-${userId.slice(0, 8)}@doorstep.test`,
        refresh_token_encrypted: "v1.e2e.not-a-real-token",
      }),
    );
  }

  /** Deletes the users (their rows go with them), then the seeded companies, jobs and contacts. */
  async cleanup(): Promise<void> {
    for (const id of this.userIds.splice(0)) {
      await this.admin.storage
        .from("documents")
        .list(id)
        .then(async ({ data }) => {
          const paths = (data ?? []).map((f) => `${id}/${f.name}`);
          if (paths.length) await this.admin.storage.from("documents").remove(paths);
        })
        .catch(() => undefined);
      await this.admin.auth.admin.deleteUser(id);
    }
    if (this.companyIds.length) {
      await this.admin.from("companies").delete().in("id", this.companyIds.splice(0));
    }
  }

  /** Runs a query and fails the test on an error. Returns the data, or null for writes that return nothing. */
  private async must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
    const { data, error } = await query;
    if (error) throw new Error(`test-project query failed: ${error.message}`);
    return data;
  }

  private async mustRow(
    query: PromiseLike<{ data: { id: unknown } | null; error: { message: string } | null }>,
  ): Promise<{ id: string }> {
    const row = await this.mustRow(query);
    if (!row) throw new Error("test-project insert returned no row");
    return { id: String(row.id) };
  }
}
