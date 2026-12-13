import { describe, expect, it, vi } from "vitest";

// A database that is behind the code (for example a missing column, Postgres 42703) answers every query
// with an error. The pages must still render: the overview loader gives null instead of throwing.
const failing = {
  from: () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: null, error: { code: "42703" } }),
    };
    return chain;
  },
};

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => failing }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => failing }));
vi.mock("@/server/services/usage", () => ({
  getUsage: async () => ({ used: 0, limit: 5, remaining: 5, plan: { name: "Free", limits: {} } }),
}));

const { getSearchOverview, loadSearchOverview } = await import("@/server/services/job-search");

describe("search overview when the database is behind", () => {
  it("throws from the strict loader", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(getSearchOverview("user-1")).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("gives null from the page loader so the page still renders", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadSearchOverview("user-1")).resolves.toBeNull();
  });
});
