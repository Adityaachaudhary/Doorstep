import { getAtsOverview } from "@/server/services/ats";
import { AtsCheckPanel } from "./ats-check";

/** Server part of Profile > ATS check: loads the latest report, feed jobs and this month's usage. */
export async function AtsSection({ userId }: { userId: string }) {
  const overview = await getAtsOverview(userId);
  return <AtsCheckPanel overview={overview} />;
}
