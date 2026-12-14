import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OPTOUT_MESSAGES, optOutReturnPath, optOutTokenSchema, parseOptOutResult } from "@/lib/optout";
import { resetRateLimits } from "@/lib/rate-limit";

const rpc = vi.fn();
vi.mock("@/config/env", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

const { POST } = await import("@/app/api/optout/route");

const TOKEN = "a".repeat(64);

function post(token: string | null, ip = "203.0.113.7") {
  const body = new URLSearchParams();
  if (token !== null) body.set("token", token);
  return new NextRequest("https://doorstep.example/api/optout", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "x-forwarded-for": ip },
    body,
  });
}

describe("opt-out helpers", () => {
  it("accepts the tokens the claim makes and refuses anything unsafe", () => {
    expect(optOutTokenSchema.safeParse(TOKEN).success).toBe(true);
    for (const bad of ["short", "a".repeat(201), `${"a".repeat(20)}/../x`, `${"a".repeat(20)}?x=1`]) {
      expect(optOutTokenSchema.safeParse(bad).success).toBe(false);
    }
  });
  it("reads only known results", () => {
    expect(parseOptOutResult("done")).toBe("done");
    expect(parseOptOutResult(["limited"])).toBe("limited");
    expect(parseOptOutResult("weird")).toBeNull();
    expect(parseOptOutResult(undefined)).toBeNull();
  });
  it("never puts an unsafe token in the return path", () => {
    expect(optOutReturnPath(TOKEN, "done")).toBe(`/optout/${TOKEN}?result=done`);
    expect(optOutReturnPath("https://evil.example", "done")).toBe("/optout/invalid?result=done");
  });
  it("uses plain confirmation text", () => {
    expect(OPTOUT_MESSAGES.done).toContain("You will not be contacted again");
  });
});

describe("opt-out confirm route", () => {
  beforeEach(() => {
    rpc.mockReset();
    resetRateLimits();
  });

  it("confirms a token in the database and shows done", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const res = await POST(post(TOKEN));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`https://doorstep.example/optout/${TOKEN}?result=done`);
    expect(rpc).toHaveBeenCalledWith("confirm_optout", { p_token: TOKEN });
  });

  it("answers an unknown token exactly like a known one", async () => {
    rpc
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: false, error: null });
    const other = "b".repeat(64);
    const known = await POST(post(TOKEN));
    const unknown = await POST(post(other));
    expect(known.status).toBe(unknown.status);
    expect(known.headers.get("location")?.replace(TOKEN, "T")).toBe(
      unknown.headers.get("location")?.replace(other, "T"),
    );
  });

  it("does not call the database for a malformed or missing token", async () => {
    for (const bad of ["x", null, "<script>alert(1)</script>"]) {
      const res = await POST(post(bad));
      expect(res.headers.get("location")).toBe("https://doorstep.example/optout/invalid?result=done");
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("is safe to repeat", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await POST(post(TOKEN));
    const again = await POST(post(TOKEN));
    expect(again.headers.get("location")).toContain("result=done");
  });

  it("limits requests from one network address", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    for (let i = 0; i < 10; i++) await POST(post(TOKEN));
    const limited = await POST(post(TOKEN));
    expect(limited.headers.get("location")).toContain("result=limited");
    expect(rpc).toHaveBeenCalledTimes(10);
    const elsewhere = await POST(post(TOKEN, "198.51.100.2"));
    expect(elsewhere.headers.get("location")).toContain("result=done");
  });

  it("asks to try again when the database fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "secret detail" } });
    const res = await POST(post(TOKEN));
    expect(res.headers.get("location")).toContain("result=error");
  });
});
