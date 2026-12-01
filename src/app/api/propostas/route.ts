import { NextResponse } from "next/server";
import { ensureSchema, sql, upsertProposta, type Ingest } from "@/lib/db";
import { praca } from "@/lib/pracas";

// Lista com busca/filtros/paginação.
export async function GET(req: Request) {
  await ensureSchema();
  const q = new URL(req.url).searchParams;
  const busca = (q.get("q") || "").trim();
  const digits = busca.replace(/\D/g, "");
  const params: unknown[] = [];
  const p = (v: unknown) => (params.push(v), `$${params.length}`);
  const conds: string[] = ["TRUE"];

  if (busca) {
    const like = p(`%${busca}%`);
    const parts = [
      `razao_social ILIKE ${like}`, `titular ILIKE ${like}`, `numero_proposta ILIKE ${like}`,
      `vendedor_nome ILIKE ${like}`, `dados->>'responsavel_nome' ILIKE ${like}`, `(dados->'beneficiarios')::text ILIKE ${like}`,
    ];
    if (digits.length >= 3) {
      const ld = p(`%${digits}%`);
      parts.push(`cnpj LIKE ${ld}`, `regexp_replace((dados->'beneficiarios')::text, '[.\\-/]', '', 'g') LIKE ${ld}`);
    }
    conds.push(`(${parts.join(" OR ")})`);
  }
  if (q.get("praca")) conds.push(`praca_codigo = ${p(q.get("praca"))}`);
  if (q.get("vendedor")) conds.push(`vendedor_nome = ${p(q.get("vendedor"))}`);
  if (q.get("status")) conds.push(`status = ${p(q.get("status"))}`);
  if (q.get("supervisor") === "__sem__") conds.push(`vendedor_nome NOT IN (SELECT vendedor_nome FROM vendedor_supervisor)`);
  else if (q.get("supervisor")) conds.push(`vendedor_nome IN (SELECT vendedor_nome FROM vendedor_supervisor WHERE supervisor = ${p(q.get("supervisor"))})`);
  if (q.get("plano")) conds.push(`dados->'planos' @> ${p(JSON.stringify([{ nome: q.get("plano") }]))}::jsonb`);
  if (q.get("origem")) conds.push(`origem = ${p(q.get("origem"))}`);
  if (q.get("de")) conds.push(`data_proposta >= ${p(q.get("de"))}::date`);
  if (q.get("ate")) conds.push(`data_proposta <= ${p(q.get("ate"))}::date`);
  const where = conds.join(" AND ");

  const page = Math.max(1, Number(q.get("page") || 1));
  const size = Math.min(200, Math.max(10, Number(q.get("size") || 50)));

  const [rows, tot, facets, meta] = await Promise.all([
    sql.query(
      `SELECT id, numero_proposta, planium_id, origem, praca_codigo, praca_nome, vendedor_codigo, vendedor_nome, corretora_nome,
          to_char(data_proposta,'YYYY-MM-DD') AS data_proposta, to_char(data_vigencia,'YYYY-MM-DD') AS data_vigencia, status, cnpj,
          razao_social, titular, total_vidas, valor_total::float AS valor_total, dados, drive_file_id IS NOT NULL AS tem_pdf,
          (SELECT supervisor FROM vendedor_supervisor vs WHERE vs.vendedor_nome = propostas.vendedor_nome) AS supervisor
        FROM propostas WHERE ${where}
        ORDER BY data_proposta DESC NULLS LAST, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`,
      params
    ),
    sql.query(
      `SELECT count(*)::int AS n, COALESCE(sum(total_vidas),0)::int AS vidas, COALESCE(sum(valor_total),0)::float AS valor
        FROM propostas WHERE ${where}`,
      params
    ),
    sql`SELECT
      (SELECT json_agg(json_build_object('codigo', c, 'nome', n) ORDER BY n) FROM (SELECT DISTINCT praca_codigo c, praca_nome n FROM propostas WHERE praca_codigo IS NOT NULL) a) AS pracas,
      (SELECT json_agg(json_build_object('nome', n, 'praca', pc) ORDER BY n) FROM (SELECT DISTINCT vendedor_nome n, praca_codigo pc FROM propostas WHERE vendedor_nome IS NOT NULL AND vendedor_nome <> '') b) AS vendedores,
      (SELECT json_agg(DISTINCT status) FROM propostas WHERE status IS NOT NULL) AS status,
      (SELECT json_agg(json_build_object('nome', s, 'vendedores', v) ORDER BY s) FROM (SELECT supervisor s, json_agg(vendedor_nome) v FROM vendedor_supervisor GROUP BY supervisor) c) AS supervisores,
      (SELECT json_agg(json_build_object('nome', n, 'qtd', q) ORDER BY n) FROM (SELECT pl->>'nome' n, count(*)::int q FROM propostas, jsonb_array_elements(dados->'planos') pl WHERE pl->>'tipo' = 'SAUDE' AND COALESCE(pl->>'nome','') <> '' GROUP BY 1) d) AS planos`,
    sql`SELECT valor, atualizado FROM meta WHERE chave = 'ultima_execucao'`,
  ]);
  // nome da praça sempre pelo cadastro atual (pracas.ts), mesmo para propostas antigas
  for (const r of rows) r.praca_nome = praca(r.praca_codigo).nome;
  const f = facets[0];
  if (f?.pracas) f.pracas = [...new Map((f.pracas as { codigo: string }[]).map((x) => [x.codigo, { codigo: x.codigo, nome: praca(x.codigo).nome }])).values()];
  return NextResponse.json({ rows, total: tot[0], facets: f, page, size, robo: meta[0] || null });
}

// Salvar proposta anexada manualmente (já lida no navegador e com o PDF já no Drive).
export async function POST(req: Request) {
  const body = (await req.json()) as Ingest;
  if (!body?.dados?.numero_proposta) return NextResponse.json({ error: "Número da proposta é obrigatório" }, { status: 400 });
  await ensureSchema();
  const [exist] = await sql`SELECT id FROM propostas WHERE numero_proposta = ${body.dados.numero_proposta}`;
  if (exist) return NextResponse.json({ error: `A proposta ${body.dados.numero_proposta} já está na base — não foi adicionada para evitar duplicidade.` }, { status: 409 });
  const id = await upsertProposta({ ...body, origem: "manual" });
  return NextResponse.json({ ok: true, id });
}
