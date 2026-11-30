import { NextResponse } from "next/server";
import { COOKIE, sessionValue } from "@/lib/auth";

export async function POST(req: Request) {
  const { senha } = await req.json().catch(() => ({}));
  if (!process.env.SITE_PASSWORD || senha !== process.env.SITE_PASSWORD)
    return NextResponse.json({ error: "Senha incorreta" }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, await sessionValue(), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
}
