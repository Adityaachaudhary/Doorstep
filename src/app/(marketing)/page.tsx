import { headers } from "next/headers";
import { LandingContent } from "@/components/features/marketing/landing-content";
import { currencyForCountry } from "@/config/plans";

/** Landing page (task T28, design.md 5.3 and 10). Real content only: no statistics, logos or testimonials. */
export default async function LandingPage() {
  // Rupees for visitors in India, dollars elsewhere (D-062).
  const country = (await headers()).get("x-vercel-ip-country");
  return <LandingContent currency={currencyForCountry(country)} />;
}
