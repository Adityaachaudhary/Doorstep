import type { Metadata } from "next";
import { headers } from "next/headers";
import { PricingContent } from "@/components/features/marketing/pricing-content";
import { currencyForCountry, parseCurrency } from "@/config/plans";

export const metadata: Metadata = { title: "Pricing" };

/** Pricing (task T28, D-062). Plans, prices and limits come from config/plans.ts only. */
export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, head] = await Promise.all([searchParams, headers()]);
  // Rupees for visitors in India, dollars elsewhere, unless the visitor picked one.
  const currency = parseCurrency(params.currency) ?? currencyForCountry(head.get("x-vercel-ip-country"));
  return <PricingContent currency={currency} />;
}
