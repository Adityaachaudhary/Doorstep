import { NextResponse } from "next/server";

/** TODO(T20): exchange the code, encrypt the refresh token (src/lib/gmail/crypto.ts) and store it in gmail_connections. */
export async function GET() {
  return NextResponse.json({ error: "Gmail connection is built in task T20." }, { status: 501 });
}
