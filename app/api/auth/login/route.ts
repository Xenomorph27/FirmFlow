import { NextResponse } from "next/server";
import { checkLogin, startSession } from "@/lib/auth";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const user = checkLogin(String(body.email ?? ""), String(body.password ?? ""));
  if (!user) return NextResponse.json({ error: "Wrong email or password." }, { status: 401 });
  await startSession(user.id);
  return NextResponse.json({ ok: true, user });
}
