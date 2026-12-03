import type { Metadata } from "next";
import { PlannedScreen } from "@/components/features/planned-screen";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { PLAN_ORDER, PLANS, getPlan } from "@/config/plans";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/server/services/auth";

export const metadata: Metadata = { title: "Billing" };

export default async function BillingPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("plan").eq("id", user.id).maybeSingle();
  const current = getPlan((data as { plan?: string } | null)?.plan);

  return (
    <>
      <PageHeader title="Billing" description="Your plan and limits." />
      <Panel className="mb-6">
        <div className="flex items-center gap-3">
          <h2 className="text-h3">Current plan: {current.name}</h2>
          <Badge tone="primary">Active</Badge>
        </div>
        <p className="mt-1 text-fg-muted">{current.summary}</p>
        <p className="mt-3 text-body-sm text-fg-muted">
          Plans available: {PLAN_ORDER.map((id) => PLANS[id].name).join(", ")}. Prices are not final.
        </p>
      </Panel>
      <PlannedScreen
        title="Change your plan"
        taskId="T25"
        description="Choose a plan with Stripe, manage payment details, and see your usage."
      />
    </>
  );
}
