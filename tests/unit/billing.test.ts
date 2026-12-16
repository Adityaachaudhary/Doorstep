import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import {
  effectivePlan,
  handleStripeEvent,
  isRestricted,
  mapStripeStatus,
  planForPrice,
  priceForPlan,
  subscriptionIdOf,
  subscriptionUpdate,
  type SubscriptionUpdate,
} from "@/lib/billing/subscription";

const PRICES = { pro_inr_month: "price_pro", max_usd_quarter: "price_max_q", max_inr_month: "price_max" };
const WEBHOOK_SECRET = "whsec_test_secret";

const env = {
  STRIPE_SECRET_KEY: "sk_test_123" as string | undefined,
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET as string | undefined,
};
const apply =
  vi.fn<(u: SubscriptionUpdate) => Promise<"applied" | "duplicate" | "unknown_customer" | "stale">>();
const retrieve = vi.fn<(id: string) => Promise<Stripe.Subscription>>();
const stripe = new Stripe("sk_test_123");

vi.mock("@/config/env", () => ({ getServerEnv: () => env }));
vi.mock("@/lib/billing/stripe", () => ({
  getStripe: () => ({ webhooks: stripe.webhooks, subscriptions: { retrieve } }),
  stripePrices: () => PRICES,
}));
vi.mock("@/server/services/billing", () => ({
  applySubscriptionUpdate: (u: SubscriptionUpdate) => apply(u),
}));

const { POST } = await import("@/app/api/webhooks/stripe/route");

function sub(overrides: Partial<Record<string, unknown>> = {}): Stripe.Subscription {
  return {
    id: "sub_1",
    object: "subscription",
    customer: "cus_1",
    status: "active",
    items: { data: [{ price: { id: "price_pro" }, current_period_end: 1_800_000_000 }] },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function event(type: string, object: Record<string, unknown>, id = "evt_1"): Stripe.Event {
  return { id, type, data: { object } } as unknown as Stripe.Event;
}

describe("price and plan mapping", () => {
  it("maps plans to prices and back", () => {
    expect(priceForPlan("pro", "inr", "month", PRICES)).toBe("price_pro");
    expect(priceForPlan("pro", "usd", "month", PRICES)).toBeNull();
    expect(planForPrice("price_pro", PRICES)).toBe("pro");
    // Any currency or period of a plan maps back to that plan.
    expect(planForPrice("price_max_q", PRICES)).toBe("max");
    expect(planForPrice("price_unknown", PRICES)).toBe("free");
    expect(planForPrice("price_other", PRICES)).toBe("free");
    expect(planForPrice(null, PRICES)).toBe("free");
  });

  it("maps Stripe statuses onto ours", () => {
    expect(mapStripeStatus("active")).toBe("active");
    expect(mapStripeStatus("trialing")).toBe("trialing");
    expect(mapStripeStatus("unpaid")).toBe("past_due");
    expect(mapStripeStatus("paused")).toBe("past_due");
    expect(mapStripeStatus("incomplete_expired")).toBe("canceled");
    expect(mapStripeStatus("something_new")).toBe("incomplete");
  });

  it("gives paid limits only while active or trialing", () => {
    expect(effectivePlan("max", "active")).toBe("max");
    expect(effectivePlan("pro", "trialing")).toBe("pro");
    expect(effectivePlan("pro", "past_due")).toBe("free");
    expect(effectivePlan("pro", "canceled")).toBe("free");
    expect(effectivePlan("pro", null)).toBe("free");
    expect(isRestricted("past_due")).toBe(true);
    expect(isRestricted("canceled")).toBe(false);
  });
});

describe("subscriptionUpdate", () => {
  it("reads customer, plan, status and period end", () => {
    expect(subscriptionUpdate({ id: "evt_9", type: "customer.subscription.updated" }, sub(), PRICES)).toEqual(
      {
        eventId: "evt_9",
        eventType: "customer.subscription.updated",
        customerId: "cus_1",
        subscriptionId: "sub_1",
        plan: "pro",
        status: "active",
        periodEnd: new Date(1_800_000_000 * 1000).toISOString(),
      },
    );
  });

  it("accepts an expanded customer and a missing period end", () => {
    const update = subscriptionUpdate(
      { id: "e", type: "t" },
      sub({ customer: { id: "cus_2" }, items: { data: [{ price: { id: "price_max" } }] } }),
      PRICES,
    );
    expect(update?.customerId).toBe("cus_2");
    expect(update?.plan).toBe("max");
    expect(update?.periodEnd).toBeNull();
  });
});

describe("subscriptionIdOf", () => {
  it("finds the subscription for each event billing uses", () => {
    expect(
      subscriptionIdOf(event("checkout.session.completed", { mode: "subscription", subscription: "sub_a" })),
    ).toBe("sub_a");
    expect(
      subscriptionIdOf(event("checkout.session.completed", { mode: "payment", subscription: null })),
    ).toBe(null);
    expect(subscriptionIdOf(event("customer.subscription.deleted", { id: "sub_b" }))).toBe("sub_b");
    expect(
      subscriptionIdOf(
        event("invoice.payment_failed", { parent: { subscription_details: { subscription: "sub_c" } } }),
      ),
    ).toBe("sub_c");
    expect(subscriptionIdOf(event("invoice.paid", { subscription: { id: "sub_d" } }))).toBe("sub_d");
    expect(subscriptionIdOf(event("invoice.paid", { parent: null }))).toBeNull();
    expect(subscriptionIdOf(event("charge.refunded", { id: "ch_1" }))).toBeNull();
  });
});

describe("handleStripeEvent", () => {
  it("ignores events billing does not use without calling Stripe", async () => {
    const deps = { prices: PRICES, retrieveSubscription: vi.fn(), apply: vi.fn() };
    expect(await handleStripeEvent(event("charge.refunded", {}), deps)).toBe("ignored");
    expect(deps.retrieveSubscription).not.toHaveBeenCalled();
    expect(deps.apply).not.toHaveBeenCalled();
  });

  it("applies the subscription as Stripe reports it now, not the event payload", async () => {
    const deps = {
      prices: PRICES,
      retrieveSubscription: vi.fn(async () => sub({ status: "past_due" })),
      apply: vi.fn(async () => "applied" as const),
    };
    const outcome = await handleStripeEvent(
      event("invoice.payment_failed", { parent: { subscription_details: { subscription: "sub_1" } } }),
      deps,
    );
    expect(outcome).toBe("applied");
    expect(deps.retrieveSubscription).toHaveBeenCalledWith("sub_1");
    expect(deps.apply).toHaveBeenCalledWith(expect.objectContaining({ status: "past_due", plan: "pro" }));
  });

  it("passes the database outcome through for duplicates and replays", async () => {
    const deps = {
      prices: PRICES,
      retrieveSubscription: vi.fn(async () => sub()),
      apply: vi.fn(async () => "duplicate" as const),
    };
    expect(await handleStripeEvent(event("customer.subscription.updated", { id: "sub_1" }), deps)).toBe(
      "duplicate",
    );
  });

  it("throws when Stripe fails so the webhook is retried", async () => {
    const deps = {
      prices: PRICES,
      retrieveSubscription: vi.fn(async () => {
        throw new Error("stripe down");
      }),
      apply: vi.fn(),
    };
    await expect(
      handleStripeEvent(event("customer.subscription.updated", { id: "sub_1" }), deps),
    ).rejects.toThrow();
    expect(deps.apply).not.toHaveBeenCalled();
  });
});

describe("POST /api/webhooks/stripe", () => {
  const payload = JSON.stringify({
    id: "evt_route",
    object: "event",
    type: "customer.subscription.updated",
    data: { object: { id: "sub_1", object: "subscription" } },
  });

  function request(body: string, signature: string | null) {
    const headers = new Headers({ "content-type": "application/json" });
    if (signature) headers.set("stripe-signature", signature);
    return new Request("http://localhost/api/webhooks/stripe", { method: "POST", body, headers }) as never;
  }

  const sign = (body: string, secret = WEBHOOK_SECRET) =>
    stripe.webhooks.generateTestHeaderString({ payload: body, secret });

  it("answers 503 when Stripe is not configured", async () => {
    env.STRIPE_WEBHOOK_SECRET = undefined;
    const res = await POST(request(payload, sign(payload)));
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    expect(res.status).toBe(503);
  });

  it("rejects a missing or wrong signature without touching the database", async () => {
    apply.mockReset();
    expect((await POST(request(payload, null))).status).toBe(400);
    expect((await POST(request(payload, sign(payload, "whsec_other")))).status).toBe(400);
    expect((await POST(request(payload.replace("sub_1", "sub_2"), sign(payload)))).status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });

  it("applies a correctly signed event and answers 200", async () => {
    apply.mockReset().mockResolvedValue("applied");
    retrieve.mockReset().mockResolvedValue(sub());
    const res = await POST(request(payload, sign(payload)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, outcome: "applied" });
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ eventId: "evt_route", plan: "pro" }));
  });

  it("answers 500 when the database write fails so Stripe retries", async () => {
    apply.mockReset().mockRejectedValue(new Error("db down"));
    retrieve.mockReset().mockResolvedValue(sub());
    const res = await POST(request(payload, sign(payload)));
    expect(res.status).toBe(500);
  });
});

describe("plans, prices and currencies (D-062)", () => {
  it("has the agreed Free limits and the prices in rupees and dollars", async () => {
    const { PLANS } = await import("@/config/plans");
    expect(PLANS.free.limits).toEqual({
      job_searches: 12,
      tailored_applications: 6,
      drafts_generated: 8,
      outreach_sent: 10,
      ats_checks: 3,
      leads_unlocked: 8,
    });
    expect(PLANS.free.maxDailySendCap).toBe(2);
    expect(PLANS.pro.prices).toEqual({ inr: { month: 399, quarter: 999 }, usd: { month: 9, quarter: 24 } });
    expect(PLANS.max.prices).toEqual({ inr: { month: 799, quarter: 1999 }, usd: { month: 24, quarter: 59 } });
  });

  it("every limit grows from Free to Pro to Max", async () => {
    const { PLANS } = await import("@/config/plans");
    for (const metric of Object.keys(PLANS.free.limits) as Array<keyof typeof PLANS.free.limits>) {
      expect(PLANS.pro.limits[metric]!).toBeGreaterThan(PLANS.free.limits[metric]!);
      expect(PLANS.max.limits[metric]!).toBeGreaterThan(PLANS.pro.limits[metric]!);
    }
  });

  it("shows rupees in India and dollars elsewhere", async () => {
    const { currencyForCountry, formatPrice, parseCurrency } = await import("@/config/plans");
    expect(currencyForCountry("IN")).toBe("inr");
    expect(currencyForCountry("in")).toBe("inr");
    expect(currencyForCountry("US")).toBe("usd");
    expect(currencyForCountry(null)).toBe("usd");
    expect(parseCurrency("inr")).toBe("inr");
    expect(parseCurrency("eur")).toBeNull();
    expect(formatPrice(1999, "inr")).toBe("₹1,999");
    expect(formatPrice(24, "usd")).toBe("$24");
  });

  it("names each price setting and lists only the periods that have a price", async () => {
    const { offeredIntervals, priceEnvName } = await import("@/lib/billing/subscription");
    expect(priceEnvName("max", "inr", "quarter")).toBe("STRIPE_PRICE_MAX_INR_QUARTER");
    expect(offeredIntervals("max", "inr", PRICES)).toEqual(["month"]);
    expect(offeredIntervals("max", "usd", PRICES)).toEqual(["quarter"]);
    expect(offeredIntervals("pro", "usd", PRICES)).toEqual([]);
  });
});
