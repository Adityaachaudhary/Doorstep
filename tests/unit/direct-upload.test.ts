import { beforeEach, describe, expect, it, vi } from "vitest";
import { FILE_LIMITS } from "@/config/constants";
import { fileExtension, parseUploadPath, planUpload } from "@/lib/documents/upload";
import { uploadFinishSchema, uploadRequestSchema } from "@/lib/validation/upload";

const uploadToSignedUrl = vi.fn();
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl }) } }),
}));

const { uploadDirect, UPLOAD_FAILED } = await import("@/lib/documents/direct-upload");

const USER = "0f8fad5b-d9cb-469f-a165-70867728950e";
const OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

describe("planUpload", () => {
  it("plans a path in the user's own folder with the bucket's content type", () => {
    const plan = planUpload("resume", USER, { fileName: "My CV (final).PDF", size: 1000 }, ID);
    expect(plan).toEqual({
      ok: true,
      upload: {
        path: `${USER}/resume/${ID}/My-CV-final.pdf`,
        contentType: "application/pdf",
        extension: "pdf",
      },
    });
  });

  it("maps LinkedIn CSV and ZIP to the types the bucket accepts", () => {
    const csv = planUpload("linkedin", USER, { fileName: "Profile.csv", size: 10 }, ID);
    const zip = planUpload("linkedin", USER, { fileName: "Basic_LinkedInDataExport.zip", size: 10 }, ID);
    expect(csv.ok && csv.upload.contentType).toBe("text/csv");
    expect(zip.ok && zip.upload.contentType).toBe("application/zip");
  });

  it("refuses empty, too large and unsupported files", () => {
    expect(planUpload("resume", USER, { fileName: "a.pdf", size: 0 }, ID)).toEqual({
      ok: false,
      error: "empty",
    });
    expect(
      planUpload("resume", USER, { fileName: "a.pdf", size: FILE_LIMITS.maxUploadBytes + 1 }, ID),
    ).toEqual({
      ok: false,
      error: "tooLarge",
    });
    expect(planUpload("resume", USER, { fileName: "a.pdf", size: FILE_LIMITS.maxUploadBytes }, ID).ok).toBe(
      true,
    );
    expect(planUpload("resume", USER, { fileName: "a.csv", size: 10 }, ID)).toEqual({
      ok: false,
      error: "wrongType",
    });
    expect(planUpload("linkedin", USER, { fileName: "a.docx", size: 10 }, ID)).toEqual({
      ok: false,
      error: "wrongType",
    });
    expect(planUpload("resume", USER, { fileName: "noextension", size: 10 }, ID)).toEqual({
      ok: false,
      error: "wrongType",
    });
  });

  it("round-trips through parseUploadPath", () => {
    const plan = planUpload("linkedin", USER, { fileName: "../../evil/Profile.pdf", size: 10 }, ID);
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.upload.path).toBe(`${USER}/linkedin/${ID}/Profile.pdf`);
    expect(parseUploadPath("linkedin", USER, plan.upload.path)).toEqual({ uploadId: ID, extension: "pdf" });
  });
});

describe("parseUploadPath", () => {
  const good = `${USER}/resume/${ID}/cv.docx`;

  it("accepts only the user's own planned paths", () => {
    expect(parseUploadPath("resume", USER, good)).toEqual({ uploadId: ID, extension: "docx" });
    expect(parseUploadPath("resume", OTHER, good)).toBeNull();
    expect(parseUploadPath("linkedin", USER, good)).toBeNull();
  });

  it("rejects traversal, extra folders, bad ids and bad names", () => {
    for (const path of [
      `${USER}/resume/${ID}/../cv.pdf`,
      `${USER}/resume/${ID}/x/cv.pdf`,
      `${USER}/resume/not-a-uuid/cv.pdf`,
      `${USER}/resume/${ID}/cv.exe`,
      `${USER}/resume/${ID}/.pdf`,
      `${USER}/resume/${ID}/c v.pdf`,
      `${USER}/generated/${ID}/cv.pdf`,
      `/${USER}/resume/${ID}/cv.pdf`,
      "",
    ]) {
      expect(parseUploadPath("resume", USER, path)).toBeNull();
    }
  });

  it("reads extensions case-insensitively", () => {
    expect(fileExtension("CV.PDF")).toBe("pdf");
    expect(fileExtension(".hidden")).toBe("");
    expect(fileExtension("folder\\name.docx")).toBe("docx");
  });
});

describe("upload schemas", () => {
  it("accepts the shapes the browser sends", () => {
    expect(uploadRequestSchema.safeParse({ fileName: "cv.pdf", size: 10 }).success).toBe(true);
    expect(uploadRequestSchema.safeParse({ fileName: "", size: 10 }).success).toBe(false);
    expect(uploadRequestSchema.safeParse({ fileName: "cv.pdf", size: 1.5 }).success).toBe(false);
    expect(uploadFinishSchema.safeParse({ path: "x" }).success).toBe(true);
    expect(uploadFinishSchema.safeParse({ path: "x".repeat(301) }).success).toBe(false);
  });
});

describe("uploadDirect", () => {
  beforeEach(() => uploadToSignedUrl.mockReset());

  const ticket = { path: `${USER}/linkedin/${ID}/Profile.csv`, token: "tok", contentType: "text/csv" };

  it("uploads with the server's content type, then finishes", async () => {
    uploadToSignedUrl.mockResolvedValue({ data: {}, error: null });
    const finish = vi.fn().mockResolvedValue({ ok: true, data: "done" });
    // Windows reports CSV files as an Excel type; the upload must carry the bucket's type instead.
    const file = new File(["a,b\n"], "Profile.csv", { type: "application/vnd.ms-excel" });
    const result = await uploadDirect(file, async () => ({ ok: true, data: ticket }), finish);
    expect(result).toEqual({ ok: true, data: "done" });
    const [path, token, body] = uploadToSignedUrl.mock.calls[0] as [string, string, Blob];
    expect([path, token, body.type, body.size]).toEqual([ticket.path, "tok", "text/csv", file.size]);
    expect(finish).toHaveBeenCalledWith({ path: ticket.path, fileName: "Profile.csv" });
  });

  it("stops at a refused start without uploading", async () => {
    const refused = { ok: false as const, error: { code: "VALIDATION" as const, message: "Too large" } };
    const finish = vi.fn();
    const result = await uploadDirect(new File(["x"], "a.pdf"), async () => refused, finish);
    expect(result).toEqual(refused);
    expect(uploadToSignedUrl).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });

  it("reports a failed or thrown upload and never finishes", async () => {
    const finish = vi.fn();
    uploadToSignedUrl.mockResolvedValueOnce({ data: null, error: { message: "exceeded" } });
    const first = await uploadDirect(
      new File(["x"], "a.csv"),
      async () => ({ ok: true, data: ticket }),
      finish,
    );
    uploadToSignedUrl.mockRejectedValueOnce(new TypeError("network"));
    const second = await uploadDirect(
      new File(["x"], "a.csv"),
      async () => ({ ok: true, data: ticket }),
      finish,
    );
    for (const result of [first, second]) {
      expect(result).toEqual({ ok: false, error: { code: "INTERNAL", message: UPLOAD_FAILED } });
    }
    expect(finish).not.toHaveBeenCalled();
  });
});
