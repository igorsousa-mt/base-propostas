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
  // remove propostas de outra corretora
  for (const n of (body.removerNumeros || []) as string[]) await sql`DELETE FROM propostas WHERE numero_proposta = ${n}`;
  // correção única das praças digitadas errado
  // nomes de vendedor em maiúsculas (o vínculo com o supervisor é pelo nome), a partir do nome original lido do PDF
  if (body.vendedorMaiusculo) {
    const a = await sql`UPDATE propostas SET vendedor_nome = NULLIF(upper(regexp_replace(trim(dados->>'vendedor_nome'), '[[:space:]]+', ' ', 'g')), '')
      WHERE dados->>'vendedor_nome' IS NOT NULL AND vendedor_nome IS DISTINCT FROM NULLIF(upper(regexp_replace(trim(dados->>'vendedor_nome'), '[[:space:]]+', ' ', 'g')), '') RETURNING 1`;
    const b = await sql`DELETE FROM vendedor_supervisor WHERE vendedor_nome NOT IN (SELECT DISTINCT vendedor_nome FROM propostas WHERE vendedor_nome IS NOT NULL)
      AND vendedor_nome NOT IN (SELECT DISTINCT vendedor_nome FROM individuais WHERE vendedor_nome IS NOT NULL) RETURNING 1`;
    return NextResponse.json({ ok: true, propostas: a.length, vinculosOrfaos: b.length });
  }
  // { aliases: [{alias, canonico}] } — junta variações de nome do mesmo vendedor
  if (body.aliases) {
    let n = 0;
    for (const { alias, canonico } of body.aliases as { alias: string; canonico: string }[]) {
      if (!alias || !canonico || alias === canonico) continue;
      await sql`INSERT INTO vendedor_alias (alias, canonico) VALUES (${alias}, ${canonico}) ON CONFLICT (alias) DO UPDATE SET canonico = EXCLUDED.canonico`;
      await sql`UPDATE vendedor_alias SET canonico = ${canonico} WHERE canonico = ${alias}`;
      n += (await sql`UPDATE propostas SET vendedor_nome = ${canonico} WHERE vendedor_nome = ${alias} RETURNING 1`).length;
      n += (await sql`UPDATE individuais SET vendedor_nome = ${canonico} WHERE vendedor_nome = ${alias} RETURNING 1`).length;
      // o supervisor passa para o nome único (se ele ainda não tiver)
      await sql`INSERT INTO vendedor_supervisor (vendedor_nome, supervisor) SELECT ${canonico}, supervisor FROM vendedor_supervisor WHERE vendedor_nome = ${alias} ON CONFLICT (vendedor_nome) DO NOTHING`;
      await sql`DELETE FROM vendedor_supervisor WHERE vendedor_nome = ${alias}`;
    }
    return NextResponse.json({ ok: true, registros: n });
  }
  // { cadastroHapvida: [{numero_proposta, data_cadastro, codigo}] } — relatório de empresas da Hapvida
  if (body.cadastroHapvida) {
    let n = 0;
    for (const c of body.cadastroHapvida as { numero_proposta: string; data_cadastro: string; codigo?: string }[])
      n += (await sql`UPDATE propostas SET data_cadastro = ${c.data_cadastro}::date, codigo_hapvida = COALESCE(${c.codigo || null}, codigo_hapvida)
        WHERE numero_proposta = ${c.numero_proposta} RETURNING 1`).length;
    return NextResponse.json({ ok: true, atualizados: n });
  }
  // { ajustes: [{numero_proposta, campos}] } — correção manual que o robô não sobrescreve
  if (body.ajustes) {
    for (const a of body.ajustes as { numero_proposta: string; campos: Record<string, unknown> }[]) {
      await sql`INSERT INTO propostas_ajustes (numero_proposta, campos) VALUES (${a.numero_proposta}, ${JSON.stringify(a.campos)})
        ON CONFLICT (numero_proposta) DO UPDATE SET campos = propostas_ajustes.campos || EXCLUDED.campos`;
      const r = (await sql`SELECT dados FROM propostas WHERE numero_proposta = ${a.numero_proposta}`)[0];
      if (r) await upsertProposta({ dados: { ...r.dados, ...a.campos }, origem: undefined } as never);
    }
    return NextResponse.json({ ok: true });
  }
  if (body.corrigirPracasDigitadas) {
    const fix = async (de: string[], para: string) => {
      const r = await sql`UPDATE propostas SET praca_codigo = ${para}, dados = jsonb_set(dados, '{praca_codigo}', to_jsonb(${para}::text)), updated_at = now()
        WHERE praca_codigo = ANY(${de}) RETURNING id`;
      return r.length;
    };
    const n1 = await fix(["152", "1567", "159", "165", "105", "175", "158"], "156");
    const n2 = await fix(["704", "753", "597", "1577190", "578", "375"], "735");
    await fix(["498A"], "49A8");
    const n5 = await fix(["9060"], "9050");
    const n3 = await sql`UPDATE propostas SET praca_codigo = COALESCE(NULLIF(corretora_nome, ''), '9050'), corretora_nome = 'AMELS',
        dados = jsonb_set(jsonb_set(dados, '{praca_codigo}', to_jsonb(COALESCE(NULLIF(corretora_nome, ''), '9050'))), '{corretora_nome}', '"AMELS"'), updated_at = now()
      WHERE praca_codigo ~ '^[^0-9]+$' RETURNING id`;
    const n4 = await sql`DELETE FROM propostas WHERE praca_codigo = '5418' RETURNING id`;
    return NextResponse.json({ ok: true, para156: n1, para735: n2, trocadas: n3.length, removidas5418: n4.length, para9050: n5 });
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
