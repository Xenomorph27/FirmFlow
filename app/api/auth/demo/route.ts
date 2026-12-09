import { NextResponse } from "next/server";
import { demoLogin, startSession } from "@/lib/auth";

/** One-click sign-in for the demo accounts on the sign-in page (see ONE_CLICK in lib/db.ts). */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const user = demoLogin(String(body.email ?? ""));
  if (!user) return NextResponse.json({ error: "One-click sign-in isn't available for this account. Use the password." }, { status: 403 });
  await startSession(user.id);
  return NextResponse.json({ ok: true, user });
}
