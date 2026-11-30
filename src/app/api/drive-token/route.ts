import { NextResponse } from "next/server";
import { hmacHex } from "@/lib/auth";

// Token curto (15 min) para o navegador enviar um PDF direto ao Apps Script do Drive.
export async function GET() {
  const secret = process.env.DRIVE_SECRET;
  const url = process.env.DRIVE_WEBAPP_URL;
  if (!secret || !url) return NextResponse.json({ error: "Drive não configurado" }, { status: 500 });
  const exp = String(Date.now() + 15 * 60 * 1000);
  return NextResponse.json({ url, token: `${exp}.${await hmacHex(secret, exp)}` });
}
