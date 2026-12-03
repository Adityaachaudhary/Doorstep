import "server-only";
import Stripe from "stripe";
import { requireEnv } from "@/config/env";

let client: Stripe | null = null;

/** Lazy Stripe client. Billing is built in task T25. */
export function getStripe(): Stripe {
  client ??= new Stripe(requireEnv("STRIPE_SECRET_KEY"));
  return client;
}
