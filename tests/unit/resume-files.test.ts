import { describe, expect, it } from "vitest";
import { detectResumeType, displayFileName, safeResumeFileName } from "@/lib/documents/file-type";
import { resumeFolder } from "@/server/services/resumes";

const bytes = (...parts: Array<string | number[]>) =>
  Uint8Array.from(
    parts.flatMap((part) => (typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part)),
  );

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const docx = bytes(ZIP, "....[Content_Types].xml....word/document.xml....");

describe("detectResumeType", () => {
  it("recognises a PDF by its header, also after leading bytes", () => {
    expect(detectResumeType(bytes("%PDF-1.7\n..."))).toBe("pdf");
    expect(detectResumeType(bytes("\n\n  %PDF-1.4"))).toBe("pdf");
  });

  it("recognises a DOCX: a ZIP holding a Word document", () => {
    expect(detectResumeType(docx)).toBe("docx");
  });

  it("rejects other ZIP files, such as an XLSX or a plain archive", () => {
    expect(detectResumeType(bytes(ZIP, "[Content_Types].xml xl/workbook.xml"))).toBeNull();
    expect(detectResumeType(bytes(ZIP, "notes.txt"))).toBeNull();
  });

  it("does not let a ZIP pass as a PDF through an entry name", () => {
    expect(detectResumeType(bytes(ZIP, "%PDF-1.7.txt"))).toBeNull();
  });

  it("rejects renamed or unsupported files", () => {
    expect(detectResumeType(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBeNull(); // legacy .doc
    expect(detectResumeType(bytes([0x89], "PNG\r\n"))).toBeNull();
    expect(detectResumeType(bytes("Plain text pretending to be a resume"))).toBeNull();
    expect(detectResumeType(bytes("<html>%PDF-</html>".padStart(1100, " ")))).toBeNull(); // header too late
    expect(detectResumeType(new Uint8Array())).toBeNull();
  });
});

describe("safeResumeFileName", () => {
  it("keeps a readable name and uses the extension of the detected type", () => {
    expect(safeResumeFileName("Jane Doe Resume (2026).PDF", "pdf")).toBe("Jane-Doe-Resume-2026.pdf");
    expect(safeResumeFileName("resume.pdf", "docx")).toBe("resume.docx");
  });

  it("drops folders and path tricks", () => {
    expect(safeResumeFileName("../../other-user/resume.pdf", "pdf")).toBe("resume.pdf");
    expect(safeResumeFileName("C:\\Users\\me\\cv.docx", "docx")).toBe("cv.docx");
  });

  it("falls back to a default name and limits length", () => {
    expect(safeResumeFileName("日本語.pdf", "pdf")).toBe("resume.pdf");
    expect(safeResumeFileName(".pdf", "pdf")).toBe("resume.pdf");
    expect(safeResumeFileName(`${"a".repeat(300)}.pdf`, "pdf").length).toBeLessThanOrEqual(100);
  });
});

describe("displayFileName", () => {
  it("keeps the user's name but removes folders and control characters", () => {
    expect(displayFileName("My résumé.pdf")).toBe("My résumé.pdf");
    expect(displayFileName("a/b/c\u0000v.pdf")).toBe("cv.pdf");
    expect(displayFileName("")).toBe("resume");
  });
});

describe("resumeFolder", () => {
  it("is the owner's own resume folder", () => {
    expect(resumeFolder("u1")).toBe("u1/resume/");
  });
});
