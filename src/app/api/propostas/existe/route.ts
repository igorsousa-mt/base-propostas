import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";

// Verifica se o nº da proposta já está na base (usado pelo "Anexar proposta").
export async function GET(req: Request) {
  const numero = (new URL(req.url).searchParams.get("numero") || "").trim();
  if (!numero) return NextResponse.json({ existe: false });
  await ensureSchema();
  const [r] = await sql`SELECT id, numero_proposta, titular, razao_social, origem, to_char(data_proposta,'DD/MM/YYYY') AS data, praca_codigo
    FROM propostas WHERE numero_proposta = ${numero}`;
  return NextResponse.json(r ? { existe: true, proposta: r } : { existe: false });
}
