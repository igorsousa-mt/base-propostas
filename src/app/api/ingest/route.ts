import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql, upsertProposta, type Ingest } from "@/lib/db";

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
  for (const v of (body.docusignVistos || []) as { envelope_id: string; situacao: string; numero_proposta?: string; assunto?: string }[]) {
    await sql`INSERT INTO docusign_vistos (envelope_id, situacao, numero_proposta, assunto)
      VALUES (${v.envelope_id}, ${v.situacao}, ${v.numero_proposta ?? null}, ${v.assunto ?? null})
      ON CONFLICT (envelope_id) DO UPDATE SET situacao = EXCLUDED.situacao, visto_em = now()`;
  }
  let atualizados = 0;
  for (const s of body.status || []) {
    const r = await sql`UPDATE propostas SET status = ${s.status}, planium_id = COALESCE(planium_id, ${s.planium_id ?? null}),
      data_vigencia = COALESCE(${s.data_vigencia ?? null}::date, data_vigencia), updated_at = now()
      WHERE (numero_proposta = ${String(s.numero_proposta)} OR planium_id = ${s.planium_id ?? null})
        AND status IS DISTINCT FROM ${s.status}
      RETURNING id`;
    atualizados += r.length;
  }
  // praça sempre a do PDF (corrige registros antigos gravados com a filial do acesso)
  if (body.corrigirPracas) {
    // praca_codigo_pdf existe nos registros gravados enquanto valia a regra antiga (filial do acesso)
    const r = await sql`UPDATE propostas SET
        praca_codigo = COALESCE(NULLIF(dados->>'praca_codigo_pdf', ''), dados->>'praca_codigo'),
        dados = jsonb_set(dados - 'praca_codigo_pdf', '{praca_codigo}', to_jsonb(COALESCE(NULLIF(dados->>'praca_codigo_pdf', ''), dados->>'praca_codigo'))),
        updated_at = now()
      WHERE COALESCE(NULLIF(dados->>'praca_codigo_pdf', ''), dados->>'praca_codigo', '') <> ''
        AND (dados ? 'praca_codigo_pdf' OR praca_codigo IS DISTINCT FROM dados->>'praca_codigo')
      RETURNING id`;
    atualizados += r.length;
  }
  if (body.execucaoDocusign) {
    await sql`INSERT INTO meta (chave, valor, atualizado) VALUES ('ultima_execucao_docusign', ${JSON.stringify(body.execucaoDocusign)}, now())
      ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado = now()`;
  }
  if (body.execucao) {
    await sql`INSERT INTO meta (chave, valor, atualizado) VALUES ('ultima_execucao', ${JSON.stringify(body.execucao)}, now())
      ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado = now()`;
  }
  return NextResponse.json({ ok: true, ids, atualizados, erros });
}
