import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql, upsertProposta, type Ingest } from "@/lib/db";
import { praca } from "@/lib/pracas";

export const maxDuration = 60;

// Robô: envia propostas lidas (uma ou várias) e/ou atualizações de status.
// body: { propostas?: Ingest[], status?: {numero_proposta, planium_id, status, data_vigencia}[] }
export async function POST(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  const body = await req.json();
  await ensureSchema();
  const ids: number[] = [];
  const erros: string[] = [];
  for (const p of (body.propostas || []) as Ingest[]) {
    try {
      ids.push(await upsertProposta(p));
    } catch (e) {
      erros.push(`${p?.dados?.numero_proposta}: ${(e as Error).message}`);
    }
  }
  let atualizados = 0;
  for (const s of body.status || []) {
    const pc = s.praca_codigo ?? null;
    const pn = pc ? praca(pc).nome : null;
    const r = await sql`UPDATE propostas SET status = ${s.status}, planium_id = COALESCE(planium_id, ${s.planium_id ?? null}),
      data_vigencia = COALESCE(${s.data_vigencia ?? null}::date, data_vigencia),
      praca_codigo = COALESCE(${pc}, praca_codigo), praca_nome = COALESCE(${pn}, praca_nome), updated_at = now()
      WHERE (numero_proposta = ${String(s.numero_proposta)} OR planium_id = ${s.planium_id ?? null})
        AND (status IS DISTINCT FROM ${s.status} OR (${pc}::text IS NOT NULL AND praca_codigo IS DISTINCT FROM ${pc}))
      RETURNING id`;
    atualizados += r.length;
  }
  if (body.execucao) {
    await sql`INSERT INTO meta (chave, valor, atualizado) VALUES ('ultima_execucao', ${JSON.stringify(body.execucao)}, now())
      ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado = now()`;
  }
  return NextResponse.json({ ok: true, ids, atualizados, erros });
}
