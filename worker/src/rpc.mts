import type { RpcClient } from "./shared/sync-store.mts";

/**
 * Calls the service-role database functions (upsert_jobs and the sync bookkeeping of migration 0014) over
 * PostgREST with plain fetch, so the worker needs no packages. Errors carry the Postgres code only.
 */
export function createRestRpcClient(
  supabaseUrl: string,
  serviceKey: string,
  fetchImpl: typeof fetch = fetch,
): RpcClient {
  const base = supabaseUrl.replace(/\/+$/, "");
  return {
    async rpc(fn, args = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await fetchImpl(`${base}/rest/v1/rpc/${encodeURIComponent(fn)}`, {
          method: "POST",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(args),
          signal: controller.signal,
        });
        const text = await response.text();
        let body: unknown = null;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = null;
        }
        if (!response.ok) {
          const code = (body as { code?: unknown } | null)?.code;
          return { data: null, error: { code: typeof code === "string" ? code : `http_${response.status}` } };
        }
        return { data: body, error: null };
      } catch {
        return { data: null, error: { code: controller.signal.aborted ? "timeout" : "network" } };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
