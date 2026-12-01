import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

export async function GET(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  await ensureSchema();
  return NextResponse.json(await sql`SELECT orcamento, status FROM individuais`);
}
