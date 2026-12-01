import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { praca } from "@/lib/pracas";

// Lista de planos individuais (Portal do Corretor Hapvida) com filtros e paginação.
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
    const parts = [`contratante ILIKE ${like}`, `orcamento ILIKE ${like}`, `vendedor_nome ILIKE ${like}`, `(dados->'beneficiarios')::text ILIKE ${like}`];
    if (digits.length >= 3) parts.push(`regexp_replace(dados::text, '[.\\-/]', '', 'g') LIKE ${p(`%${digits}%`)}`);
    conds.push(`(${parts.join(" OR ")})`);
  }
  if (q.get("praca")) conds.push(`praca_codigo = ${p(q.get("praca"))}`);
  if (q.get("vendedor")) conds.push(`vendedor_nome = ${p(q.get("vendedor"))}`);
  if (q.get("supervisor") === "__sem__") conds.push(`vendedor_nome NOT IN (SELECT vendedor_nome FROM vendedor_supervisor)`);
  else if (q.get("supervisor")) conds.push(`vendedor_nome IN (SELECT vendedor_nome FROM vendedor_supervisor WHERE supervisor = ${p(q.get("supervisor"))})`);
  if (q.get("plano")) conds.push(`dados->'beneficiarios' @> ${p(JSON.stringify([{ plano: q.get("plano") }]))}::jsonb`);
  if (q.get("tipo")) conds.push(`tipo_contratante = ${p(q.get("tipo"))}`);
  if (q.get("de")) conds.push(`data_status >= ${p(q.get("de"))}::date`);
  if (q.get("ate")) conds.push(`data_status <= ${p(q.get("ate"))}::date`);
  const where = conds.join(" AND ");
  const page = Math.max(1, Number(q.get("page") || 1));
  const size = Math.min(200, Math.max(10, Number(q.get("size") || 50)));

  const [rows, tot, facets, meta] = await Promise.all([
    sql.query(
      `SELECT orcamento, praca_codigo, vendedor_codigo, vendedor_nome, tipo_contratante, contratante, status,
          to_char(data_status,'YYYY-MM-DD') AS data_status, to_char(data_envio,'YYYY-MM-DD') AS data_envio, vencimento, vigencia,
          plano, vidas, valor_total::float AS valor_total, dados,
          (SELECT supervisor FROM vendedor_supervisor vs WHERE vs.vendedor_nome = individuais.vendedor_nome) AS supervisor
        FROM individuais WHERE ${where}
        ORDER BY data_status DESC NULLS LAST, orcamento DESC LIMIT ${size} OFFSET ${(page - 1) * size}`,
      params
    ),
    sql.query(`SELECT count(*)::int AS n, COALESCE(sum(vidas),0)::int AS vidas, COALESCE(sum(valor_total),0)::float AS valor FROM individuais WHERE ${where}`, params),
    sql`SELECT
      (SELECT json_agg(DISTINCT praca_codigo) FROM individuais WHERE praca_codigo IS NOT NULL) AS pracas,
      (SELECT json_agg(json_build_object('nome', n, 'praca', pc) ORDER BY n) FROM (SELECT DISTINCT vendedor_nome n, praca_codigo pc FROM individuais WHERE COALESCE(vendedor_nome,'') <> '') b) AS vendedores,
      (SELECT json_agg(json_build_object('nome', s, 'vendedores', v) ORDER BY s) FROM (SELECT supervisor s, json_agg(vendedor_nome) v FROM vendedor_supervisor GROUP BY supervisor) c) AS supervisores,
      (SELECT json_agg(json_build_object('nome', n, 'qtd', q) ORDER BY n) FROM (SELECT b->>'plano' n, count(*)::int q FROM individuais, jsonb_array_elements(dados->'beneficiarios') b WHERE COALESCE(b->>'plano','') <> '' GROUP BY 1) d) AS planos`,
    sql`SELECT valor, atualizado FROM meta WHERE chave = 'ultima_execucao_individual'`,
  ]);
  const f = facets[0] || {};
  f.pracas = ((f.pracas as string[]) || []).map((c) => ({ codigo: c, nome: praca(c).nome })).sort((a, b) => a.nome.localeCompare(b.nome));
  return NextResponse.json({ rows, total: tot[0], facets: f, page, size, robo: meta[0] || null });
}
