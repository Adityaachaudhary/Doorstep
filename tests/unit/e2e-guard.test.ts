import { describe, expect, it } from "vitest";
import { isProductionProject, readE2EProject } from "../e2e/helpers/env";

// The signed-in e2e flows create and delete users. This guard keeps them off the production project (T31).
describe("e2e test-project guard", () => {
  const base = {
    E2E_SIGNED_IN: "1",
    E2E_SUPABASE_URL: "https://abcdefghijklmnop.supabase.co",
    E2E_SUPABASE_SERVICE_ROLE_KEY: "service-key",
    E2E_BASE_URL: "http://localhost:3457",
  };

  it("skips unless signed-in flows are asked for", () => {
    expect(readE2EProject({}).ok).toBe(false);
    expect(readE2EProject({ ...base, E2E_SIGNED_IN: undefined }).ok).toBe(false);
  });

  it("needs the test project URL, its service key and a base URL", () => {
    expect(readE2EProject({ ...base, E2E_SUPABASE_URL: "" }).ok).toBe(false);
    expect(readE2EProject({ ...base, E2E_SUPABASE_SERVICE_ROLE_KEY: undefined }).ok).toBe(false);
    expect(readE2EProject({ ...base, E2E_BASE_URL: undefined }).ok).toBe(false);
  });

  it("refuses the production project", () => {
    const result = readE2EProject({ ...base, E2E_SUPABASE_URL: "https://yqndnwjfudlndsycsmrz.supabase.co" });
    expect(result.ok).toBe(false);
    expect(isProductionProject("https://YQNDNWJFUDLNDSYCSMRZ.supabase.co/")).toBe(true);
    expect(isProductionProject("not a url")).toBe(true);
  });

  it("accepts a separate test project and reads the optional switches", () => {
    const result = readE2EProject({ ...base, E2E_AI: "1" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.project.ai).toBe(true);
      expect(result.project.stripeTestMode).toBe(false);
    }
  });
});
