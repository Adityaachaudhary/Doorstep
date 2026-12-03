"use server";

import { notBuilt, type ActionResult } from "@/lib/errors";

/**
 * Signatures for features built in later tasks (docs/Task.md). They return NOT_BUILT so screens can be
 * wired now. Replace each body in its task; keep the signature and the ActionResult contract.
 */

/** T18: create the application (plan limit check, status preparing). Never submits anything to an employer. */
export async function prepareApplicationAction(_jobId: string): Promise<ActionResult<{ id: string }>> {
  return notBuilt("T18");
}

/** T19: user approves the tailored documents. */
export async function approveApplicationAction(_id: string): Promise<ActionResult<null>> {
  return notBuilt("T19");
}

/** T19: user marks the application as applied (self-reported). */
export async function markAppliedAction(_id: string): Promise<ActionResult<null>> {
  return notBuilt("T19");
}

/** T21: pick the best valid contact and create an AI-drafted email (status draft). */
export async function createOutreachDraftAction(_jobId: string): Promise<ActionResult<{ id: string }>> {
  return notBuilt("T21");
}

/** T21: approve and schedule one specific email (calls approve_outreach). Nothing is sent without this. */
export async function approveOutreachAction(_id: string): Promise<ActionResult<null>> {
  return notBuilt("T21");
}

/** T14: queue a job search run (plan limit check, then request_job_search). */
export async function requestJobSearchAction(): Promise<ActionResult<{ runId: string }>> {
  return notBuilt("T14");
}
