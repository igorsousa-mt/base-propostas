import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, sessionValue } from "@/lib/auth";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/login") || pathname.startsWith("/api/login")) return NextResponse.next();
  // despertador da Vercel (autentica dentro da rota com CRON_SECRET)
  if (pathname === "/api/cron/robo") return NextResponse.next();
  // robô: token próprio
  const tk = process.env.INGEST_TOKEN;
  if (tk && req.headers.get("authorization") === `Bearer ${tk}`) return NextResponse.next();
  const ok = req.cookies.get(COOKIE)?.value === (await sessionValue());
  if (ok) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "não autenticado" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/((?!_next/|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|ico|webp)$).*)"] };
