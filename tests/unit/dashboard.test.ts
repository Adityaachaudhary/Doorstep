import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildActivity,
  type ApplicationActivityRow,
  type OutreachActivityRow,
} from "@/lib/dashboard/activity";

/** A fake Supabase client: each query records its filters and answers from the in-memory tables. */
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const queries: Array<{ table: string; head: boolean; filters: string[] }> = [];
let updates: Array<{ table: string; values: Row; filters: string[] }> = [];

function query(table: string) {
  const state = {
    head: false,
    filters: [] as string[],
    eq: {} as Row,
    isNull: [] as string[],
    notNull: [] as string[],
    limit: Infinity,
    update: null as Row | null,
  };
  const rows = () =>
    (tables[table] ?? []).filter(
      (r) =>
        Object.entries(state.eq).every(([k, v]) => r[k] === v) &&
        state.isNull.every((k) => r[k] == null) &&
        state.notNull.every((k) => r[k] != null),
    );
  const builder = {
    select(_cols: string, opts?: { head?: boolean }) {
      state.head = Boolean(opts?.head);
      return builder;
    },
    update(values: Row) {
      state.update = values;
      return builder;
    },
    eq(k: string, v: unknown) {
      state.eq[k] = v;
      state.filters.push(`${k}=${String(v)}`);
      return builder;
    },
    neq(k: string, v: unknown) {
      state.filters.push(`${k}!=${String(v)}`);
      return builder;
    },
    is(k: string, v: unknown) {
      if (v === null) state.isNull.push(k);
      state.filters.push(`${k} is null`);
      return builder;
    },
    not(k: string, op: string, v: unknown) {
      if (op === "is" && v === null) state.notNull.push(k);
      state.filters.push(`${k} not null`);
      return builder;
    },
    order() {
      return builder;
    },
    limit(n: number) {
      state.limit = n;
      return builder;
    },
    then(resolve: (v: unknown) => void) {
      if (state.update) {
        updates.push({ table, values: state.update, filters: state.filters });
        return resolve({ error: null });
      }
      queries.push({ table, head: state.head, filters: state.filters });
      const found = rows();
      resolve(
        state.head
          ? { count: found.length, error: null }
          : { data: found.slice(0, state.limit), error: null },
      );
    },
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: (t: string) => query(t) }) }));
vi.mock("@/server/services/onboarding", () => ({
  getOnboardingData: async () => ({ status: { done: true, missing: [] } }),
}));

const { getDashboardData } = await import("@/server/services/dashboard");
const { listRecentNotifications, markAllNotificationsRead } = await import("@/server/services/notifications");

const t = (minutes: number) => new Date(Date.UTC(2026, 11, 14, 10, minutes)).toISOString();
const job = { title: "Analyst", company_name: "Acme" };

function outreachRow(id: string, status: string, over: Partial<Row> = {}): Row {
  return {
    id,
    status,
    created_at: t(0),
    updated_at: t(1),
    approved_at: null,
    sent_at: null,
    error_code: null,
    job,
    ...over,
  };
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  queries.length = 0;
  updates = [];
});

describe("dashboard counts", () => {
  it("counts every status in the database, beyond any page size", async () => {
    tables.outreach_messages = [
      ...Array.from({ length: 1200 }, (_, i) => outreachRow(`d${i}`, "draft")),
      outreachRow("a1", "approved"),
      outreachRow("s1", "sent", { type: "initial", replied_at: t(4) }),
      outreachRow("s2", "sent", { type: "initial" }),
      outreachRow("f1", "sent", { type: "followup", replied_at: t(4) }),
      outreachRow("c1", "cancelled"),
    ];
    tables.direct_applications = [
      {
        id: "p1",
        status: "applied",
        created_at: t(0),
        updated_at: t(5),
        docs_approved_at: t(3),
        applied_at: t(5),
        job,
      },
    ];
    tables.job_matches = [{ job_id: "j1", state: "new" }];

    const data = await getDashboardData("u1");
    expect(data.outreachCounts).toEqual({ draft: 1200, approved: 1, sent: 3, failed: 0 });
    expect(data.outreachTotal).toBe(1205);
    // Reply rate counts first emails only (T39): 1 of 2.
    expect(data.replies).toEqual({ sent: 2, replied: 1 });
    expect(data.applicationCounts).toEqual({ preparing: 0, ready_for_review: 0, approved: 0, applied: 1 });
    expect(data.applicationTotal).toBe(1);
    // Every figure is a head (count) request with its status filter.
    const counts = queries.filter((q) => q.head && q.table === "outreach_messages");
    expect(counts.map((q) => q.filters[0] ?? "all").sort()).toEqual(
      [
        "all",
        "status=approved",
        "status=draft",
        "status=failed",
        "status=sent",
        "type=initial",
        "type=initial",
      ].sort(),
    );
    expect(data.recentOutreach.length).toBeLessThanOrEqual(5);
  });

  it("reports empty sections as zero totals", async () => {
    const data = await getDashboardData("u1");
    expect(data.outreachTotal).toBe(0);
    expect(data.applicationTotal).toBe(0);
    expect(data.activity).toEqual([]);
  });
});

describe("notifications bell", () => {
  it("counts all unread notifications, not only the ones shown", async () => {
    tables.notifications = Array.from({ length: 14 }, (_, i) => ({
      id: `n${i}`,
      title: "Email sent",
      body: "",
      link: i === 0 ? "https://evil.example" : "/outreach/x",
      read_at: i < 12 ? null : t(1),
      created_at: t(i),
    }));
    const bell = await listRecentNotifications();
    expect(bell.unread).toBe(12);
    expect(bell.items).toHaveLength(10);
    expect(bell.items.find((n) => n.id === "n0")?.href).toBeNull();
  });

  it("marks only unread notifications as read", async () => {
    await markAllNotificationsRead();
    expect(updates).toHaveLength(1);
    expect(updates[0]!.table).toBe("notifications");
    expect(Object.keys(updates[0]!.values)).toEqual(["read_at"]);
    expect(updates[0]!.filters).toEqual(["read_at is null"]);
  });
});

describe("activity feed", () => {
  const outreach = (over: Partial<OutreachActivityRow>): OutreachActivityRow => ({
    id: "o1",
    status: "draft",
    created_at: t(0),
    updated_at: t(0),
    approved_at: null,
    sent_at: null,
    error_code: null,
    title: "Analyst",
    company: "Acme",
    ...over,
  });
  const app = (over: Partial<ApplicationActivityRow>): ApplicationActivityRow => ({
    id: "a1",
    status: "preparing",
    created_at: t(0),
    updated_at: t(0),
    docs_approved_at: null,
    applied_at: null,
    title: "Designer",
    company: "Beta",
    ...over,
  });

  it("turns each step into an event, newest first, with links", () => {
    const events = buildActivity(
      [outreach({ status: "sent", approved_at: t(2), sent_at: t(6) })],
      [app({ status: "applied", docs_approved_at: t(4), applied_at: t(8) })],
      10,
    );
    expect(events.map((e) => e.label)).toEqual([
      "Marked as applied",
      "Email sent",
      "Documents approved",
      "Email approved and scheduled",
      "Application preparation started",
      "Email drafted",
    ]);
    expect(events[0]!.href).toBe("/applications/a1");
    expect(events[1]!.href).toBe("/outreach/o1");
  });

  it("explains failures and cancellations", () => {
    const labels = (row: Partial<OutreachActivityRow>) =>
      buildActivity([outreach(row)], [], 10).map((e) => e.label);
    expect(labels({ status: "failed", error_code: "send_unknown", updated_at: t(3) })).toContain(
      "Email may not have been sent",
    );
    expect(labels({ status: "failed", error_code: "gmail_auth", updated_at: t(3) })).toContain(
      "Email not sent",
    );
    expect(labels({ status: "cancelled", error_code: "recipient_opted_out", updated_at: t(3) })).toContain(
      "Email cancelled, the recipient opted out",
    );
    expect(labels({ status: "cancelled", updated_at: t(3) })).toContain("Email skipped");
    const appLabels = buildActivity([], [app({ status: "failed", updated_at: t(2) })], 10).map(
      (e) => e.label,
    );
    expect(appLabels).toContain("Application could not be prepared");
  });

  it("never reports delivery, opens or proof, and replies only when the user marked one", () => {
    const text = JSON.stringify(
      buildActivity(
        [outreach({ status: "sent", approved_at: t(1), sent_at: t(2) })],
        [app({ status: "applied", applied_at: t(3) })],
        10,
      ),
    ).toLowerCase();
    for (const word of ["repl", "deliver", "opened", "proof"]) expect(text).not.toContain(word);
    const marked = JSON.stringify(
      buildActivity([outreach({ status: "sent", sent_at: t(2), replied_at: t(3) })], [], 10),
    ).toLowerCase();
    expect(marked).toContain("you marked a reply");
    for (const word of ["deliver", "opened", "proof"]) expect(marked).not.toContain(word);
  });

  it("keeps only the newest events", () => {
    const rows = Array.from({ length: 8 }, (_, i) => outreach({ id: `o${i}`, created_at: t(i) }));
    const events = buildActivity(rows, [], 3);
    expect(events.map((e) => e.key)).toEqual(["outreach:o7:draft", "outreach:o6:draft", "outreach:o5:draft"]);
  });
});
