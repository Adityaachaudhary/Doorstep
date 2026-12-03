import { NextResponse } from "next/server";

/** TODO(T25): verify the signature, record the event id in webhook_events, then sync subscriptions and profiles.plan. */
export async function POST() {
  return NextResponse.json({ error: "Stripe webhook is built in task T25." }, { status: 501 });
}
