import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

// Robô: quais propostas já estão na base (para baixar só as novas).
export async function GET(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  await ensureSchema();
  const rows = await sql`SELECT numero_proposta, planium_id, status, (drive_file_id IS NOT NULL) AS no_drive, drive_file_id FROM propostas`;
  return NextResponse.json(rows);
}
