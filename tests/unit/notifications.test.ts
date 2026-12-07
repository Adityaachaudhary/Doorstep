import { describe, expect, it } from "vitest";
import { toBellNotification } from "@/server/services/notifications";

const row = {
  id: "n1",
  title: "Your jobs are ready",
  body: "Review your matches.",
  link: "/jobs",
  read_at: null,
  created_at: "2026-12-07T10:00:00Z",
};

describe("toBellNotification", () => {
  it("keeps same-site links and unread state", () => {
    expect(toBellNotification(row)).toEqual({
      id: "n1",
      title: "Your jobs are ready",
      body: "Review your matches.",
      href: "/jobs",
      read: false,
      createdAt: "2026-12-07T10:00:00Z",
    });
  });

  it("marks rows with read_at as read", () => {
    expect(toBellNotification({ ...row, read_at: "2026-12-07T11:00:00Z" }).read).toBe(true);
  });

  it.each(["https://evil.example/x", "//evil.example", "/\\evil.example", "javascript:alert(1)", "jobs"])(
    "drops off-site or malformed link %s",
    (link) => {
      expect(toBellNotification({ ...row, link }).href).toBeNull();
    },
  );

  it("handles a missing link", () => {
    expect(toBellNotification({ ...row, link: null }).href).toBeNull();
  });
});
