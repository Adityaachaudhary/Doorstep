import { describe, expect, it } from "vitest";
import { resetPasswordSchema } from "@/lib/validation/auth";

describe("resetPasswordSchema", () => {
  it("accepts matching passwords of 8 or more characters", () => {
    expect(resetPasswordSchema.safeParse({ password: "longenough", confirmPassword: "longenough" }).success).toBe(true);
  });

  it("rejects short passwords", () => {
    const result = resetPasswordSchema.safeParse({ password: "short", confirmPassword: "short" });
    expect(result.success).toBe(false);
    expect(result.error?.flatten().fieldErrors.password).toEqual(["Use at least 8 characters."]);
  });

  it("reports a mismatch on the confirmation field", () => {
    const result = resetPasswordSchema.safeParse({ password: "longenough", confirmPassword: "different1" });
    expect(result.success).toBe(false);
    expect(result.error?.flatten().fieldErrors.confirmPassword).toEqual(["The passwords do not match."]);
  });
});
