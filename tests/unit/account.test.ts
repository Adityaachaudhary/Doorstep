import { describe, expect, it, vi } from "vitest";
import { deleteAccount, type DeletionDeps } from "@/lib/account/deletion";
import { buildExport, EXPORT_TABLES, exportFileName, filePathsOf } from "@/lib/account/export";
import { changePasswordSchema, isDeleteConfirmation, nameSchema } from "@/lib/validation/account";

const deleteUserAccount = vi.fn();
vi.mock("@/config/env", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/server/services/auth", () => ({ getCurrentUser: async () => ({ id: "u1", email: "a@x.test" }) }));
vi.mock("@/server/services/account", () => ({
  deleteUserAccount: (id: string) => deleteUserAccount(id),
  changePassword: vi.fn(),
  getAccountInfo: vi.fn(),
  updateName: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signOut: async () => ({ error: null }) } }),
}));

const { deleteAccountAction } = await import("@/server/actions/account");

describe("account validation", () => {
  it("accepts the confirmation phrase without case or outer spaces", () => {
    expect(isDeleteConfirmation("delete my account")).toBe(true);
    expect(isDeleteConfirmation("  Delete My Account ")).toBe(true);
    expect(isDeleteConfirmation("delete account")).toBe(false);
    expect(isDeleteConfirmation(undefined)).toBe(false);
  });

  it("checks the password form", () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "x",
        password: "longenough",
        confirmPassword: "longenough",
      }).success,
    ).toBe(true);
    const mismatch = changePasswordSchema.safeParse({
      currentPassword: "x",
      password: "longenough",
      confirmPassword: "different",
    });
    expect(mismatch.success).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: "", password: "short", confirmPassword: "short" })
        .success,
    ).toBe(false);
  });

  it("trims and limits the name", () => {
    expect(nameSchema.parse({ fullName: "  Ann Lee " }).fullName).toBe("Ann Lee");
    expect(nameSchema.safeParse({ fullName: "   " }).success).toBe(false);
    expect(nameSchema.safeParse({ fullName: "a".repeat(121) }).success).toBe(false);
  });
});

describe("export", () => {
  it("covers every user-owned table and leaves secrets out", () => {
    const tables = EXPORT_TABLES.map((t) => t.table);
    for (const t of [
      "profiles",
      "candidate_profiles",
      "resumes",
      "linkedin_imports",
      "ats_checks",
      "job_matches",
      "lead_matches",
      "user_target_companies",
      "user_writing_rules",
      "notification_preferences",
      "job_search_runs",
      "direct_applications",
      "outreach_messages",
      "gmail_connections",
      "user_do_not_contact",
      "subscriptions",
      "usage_counters",
      "notifications",
    ]) {
      expect(tables).toContain(t);
    }
    expect(tables).not.toContain("optout_tokens");
    expect(tables).not.toContain("webhook_events");
    const selects = EXPORT_TABLES.map((t) => t.select).join(",");
    expect(selects).not.toMatch(/refresh_token|stripe_|idempotency_key/);
    expect(EXPORT_TABLES.find((t) => t.table === "gmail_connections")?.select).not.toBe("*");
  });

  it("links only files inside the user's own folder", () => {
    const files = filePathsOf(
      {
        resumes: [{ file_path: "u1/resume/r1/cv.pdf" }, { file_path: "u2/resume/r9/cv.pdf" }],
        linkedinImports: [{ file_path: null }],
        directApplications: [{ pdf_resume_path: "u1/generated/a1/resume.pdf", pdf_cover_letter_path: null }],
      },
      "u1",
    );
    expect(files).toEqual([
      { field: "resumes[0].file_path", path: "u1/resume/r1/cv.pdf" },
      { field: "directApplications[0].pdf_resume_path", path: "u1/generated/a1/resume.pdf" },
    ]);
  });

  it("builds a dated file with notes", () => {
    const now = new Date("2026-12-14T10:00:00Z");
    const out = buildExport({ profile: null }, [], now, 24);
    expect(out.format).toBe("doorstep-export");
    expect(out.exportedAt).toBe("2026-12-14T10:00:00.000Z");
    expect(out.notes[0]).toContain("24 hours");
    expect(exportFileName(now)).toBe("doorstep-export-2026-12-14.json");
  });
});

function deps(overrides: Partial<DeletionDeps> = {}) {
  const calls: string[] = [];
  const base: DeletionDeps = {
    cancelBilling: vi.fn(async () => (calls.push("billing"), { hadCustomer: true })),
    removeFiles: vi.fn(async () => (calls.push("files"), 3)),
    revokeGmail: vi.fn(async () => (calls.push("gmail"), { hadConnection: true, revoked: true })),
    deleteUser: vi.fn(async () => void calls.push("user")),
    recordAudit: vi.fn(async () => void calls.push("audit")),
  };
  return { d: { ...base, ...overrides }, calls };
}

describe("deleteAccount", () => {
  it("cancels billing, removes files, revokes Gmail, deletes the user, then records the audit", async () => {
    const { d, calls } = deps();
    const result = await deleteAccount(d);
    expect(calls).toEqual(["billing", "files", "gmail", "user", "audit"]);
    expect(result).toEqual({
      ok: true,
      meta: { had_subscription: true, had_gmail: true, gmail_revoked: true, files_removed: 3 },
    });
  });

  it("deletes nothing when Stripe cannot cancel", async () => {
    const { d } = deps({
      cancelBilling: vi.fn(async () => {
        throw new Error("stripe down");
      }),
    });
    expect(await deleteAccount(d)).toEqual({ ok: false, step: "billing" });
    expect(d.removeFiles).not.toHaveBeenCalled();
    expect(d.deleteUser).not.toHaveBeenCalled();
  });

  it("keeps the user when files cannot be removed, so it can be retried", async () => {
    const { d } = deps({
      removeFiles: vi.fn(async () => {
        throw new Error("storage down");
      }),
    });
    expect(await deleteAccount(d)).toEqual({ ok: false, step: "files" });
    expect(d.deleteUser).not.toHaveBeenCalled();
  });

  it("still deletes when Google cannot revoke the token", async () => {
    const { d } = deps({ revokeGmail: vi.fn(async () => ({ hadConnection: true, revoked: false })) });
    const result = await deleteAccount(d);
    expect(result.ok).toBe(true);
    expect(d.deleteUser).toHaveBeenCalled();
  });

  it("reports success when only the audit record fails", async () => {
    const { d } = deps({
      recordAudit: vi.fn(async () => {
        throw new Error("db");
      }),
    });
    expect((await deleteAccount(d)).ok).toBe(true);
  });

  it("reports the step when the user cannot be deleted", async () => {
    const { d } = deps({
      deleteUser: vi.fn(async () => {
        throw new Error("auth");
      }),
    });
    expect(await deleteAccount(d)).toEqual({ ok: false, step: "user" });
    expect(d.recordAudit).not.toHaveBeenCalled();
  });
});

describe("deleteAccountAction", () => {
  it("refuses without the exact phrase and deletes nothing", async () => {
    deleteUserAccount.mockReset();
    const result = await deleteAccountAction("delete");
    expect(result.ok).toBe(false);
    expect(deleteUserAccount).not.toHaveBeenCalled();
  });

  it("deletes and sends the browser to the login page", async () => {
    deleteUserAccount.mockReset().mockResolvedValue({ ok: true, meta: {} });
    const result = await deleteAccountAction("Delete my account");
    expect(deleteUserAccount).toHaveBeenCalledWith("u1");
    expect(result).toEqual({ ok: true, data: { redirectTo: "/login?deleted=1" } });
  });

  it("explains a Stripe failure", async () => {
    deleteUserAccount.mockReset().mockResolvedValue({ ok: false, step: "billing" });
    const result = await deleteAccountAction("delete my account");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(/nothing was deleted/);
  });
});
