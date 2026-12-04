import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

// Robô: quais propostas já estão na base (para baixar só as novas).
export async function GET(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  await ensureSchema();
  if (new URL(req.url).searchParams.get("docusign")) {
    const [base, vistos] = await Promise.all([
      sql`SELECT numero_proposta, envelope_id FROM propostas`,
      sql`SELECT envelope_id, situacao FROM docusign_vistos`,
    ]);
    // "rever=1": envelopes marcados como "não é PIM" voltam para nova leitura
    const rever = new URL(req.url).searchParams.get("rever");
    return NextResponse.json({
      numeros: base.map((r) => r.numero_proposta),
      envelopes: [...base.map((r) => r.envelope_id).filter(Boolean), ...vistos.filter((r) => !(rever && r.situacao === "nao_e_pim")).map((r) => r.envelope_id)],
    });
  }
  const rows = await sql`SELECT numero_proposta, planium_id, origem, status, (drive_file_id IS NOT NULL) AS no_drive, drive_file_id, drive_url, arquivo_nome FROM propostas ORDER BY numero_proposta`;
  return NextResponse.json(rows);
}
