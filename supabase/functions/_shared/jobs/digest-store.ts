// GENERATED from src/lib/digest/store.ts by scripts/build-edge-shared.mjs. Do not edit: change the source and rerun.
import type { RpcClient } from "./sync-store.ts";
import type { ClaimedDigest, DigestStore } from "./digest-run.ts";
import type { DigestJob } from "./digest-email.ts";

/** The digest claim through the service-role client (claim_digests, migration 0033). */
export function createSupabaseDigestStore(client: RpcClient): DigestStore {
  return {
    async claim(limit) {
      const { data, error } = await client.rpc("claim_digests", { p_limit: limit });
      if (error) throw new Error(`claim_digests failed: ${error.code ?? "unknown"}`);
      const rows = (data ?? []) as Array<{
        user_id: string;
        email: string;
        full_name: string | null;
        unsubscribe_token: string;
        total: number;
        jobs: Array<{
          id: string;
          title: string;
          company: string;
          location: string | null;
          score: number;
        }> | null;
      }>;
      return rows.map((r): ClaimedDigest => ({
        userId: r.user_id,
        email: r.email,
        name: r.full_name,
        unsubscribeToken: r.unsubscribe_token,
        total: r.total ?? 0,
        jobs: (r.jobs ?? []).map((j): DigestJob => ({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          score: Number(j.score) || 0,
        })),
      }));
    },
  };
}
