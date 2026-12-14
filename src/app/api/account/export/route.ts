import { NextResponse } from "next/server";
import { ACCOUNT } from "@/config/constants";
import { isSupabaseConfigured } from "@/config/env";
import { exportFileName } from "@/lib/account/export";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/rate-limit";
import { buildUserExport } from "@/server/services/account";
import { getCurrentUser } from "@/server/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Export my data" download (task T26). A GET from the signed-in user's browser returns their data as a
 * JSON file. Never cached, never logged.
 */
export async function GET() {
  if (!isSupabaseConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!rateLimit(`account-export:${user.id}`, ACCOUNT.exportsPerHour, 3_600_000).allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  try {
    const now = new Date();
    const body = JSON.stringify(await buildUserExport(user.id, now), null, 2);
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${exportFileName(now)}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (!(error instanceof AppError)) logger.error("account.export_error", { name: (error as Error)?.name });
    return NextResponse.json({ error: "export_failed" }, { status: 500 });
  }
}
