// Shared helpers for Edge Functions (Deno runtime). Functions are triggered by Supabase Cron, not by users.
// Every function must reject requests that do not carry the cron secret.

export function assertCronSecret(req: Request): Response | null {
  const expected = Deno.env.get("CRON_SECRET");
  const received = req.headers.get("x-cron-secret");
  if (!expected || !received || received !== expected) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }
  return null;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
