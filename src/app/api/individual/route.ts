import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";
import { praca } from "@/lib/pracas";
import { data, nomeArquivo, planilha } from "@/lib/excel";
import type { Individual } from "@/lib/individual";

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
  if (q.get("formato") === "xlsx") return exportar(where, params, q);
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

// Exporta em Excel tudo o que está filtrado: aba de orçamentos + aba de beneficiários (vidas).
async function exportar(where: string, params: unknown[], q: URLSearchParams) {
  const rows = await sql.query(
    `SELECT orcamento, praca_codigo, vendedor_codigo, vendedor_nome, tipo_contratante, contratante, status,
        to_char(data_status,'YYYY-MM-DD') AS data_status, to_char(data_envio,'YYYY-MM-DD') AS data_envio, vencimento, vigencia,
        plano, vidas, valor_total::float AS valor_total, dados,
        (SELECT supervisor FROM vendedor_supervisor vs WHERE vs.vendedor_nome = individuais.vendedor_nome) AS supervisor
      FROM individuais WHERE ${where} ORDER BY data_status DESC NULLS LAST, orcamento DESC`,
    params
  );
  const orc: unknown[][] = [];
  const benef: unknown[][] = [];
  for (const r of rows) {
    const d = (r.dados || {}) as Partial<Individual>;
    const c = (d.contratante || {}) as Partial<Individual["contratante"]>;
    const pr = praca(r.praca_codigo);
    const tipo = r.tipo_contratante === "RESPONSAVEL" ? "Responsável financeiro" : "Beneficiário titular";
    orc.push([
      r.orcamento, data(r.data_status), data(r.data_envio), data(r.vigencia), r.vencimento, r.status, r.praca_codigo, pr.nome, r.supervisor,
      r.vendedor_nome, r.vendedor_codigo, tipo, r.contratante, c.cpf, c.celular || c.telefone, c.email, [c.cidade, c.uf].filter(Boolean).join("/"),
      r.plano, r.vidas, d.valor_planos, d.valor_desconto, d.taxa_adesao, r.valor_total,
    ]);
    for (const b of d.beneficiarios || [])
      benef.push([
        r.orcamento, data(r.data_status), r.praca_codigo, pr.nome, r.supervisor, r.vendedor_nome, r.contratante,
        b.tipo === "TITULAR" ? "Titular" : "Dependente", b.nome, b.cpf, data(b.nascimento), b.idade, b.sexo, b.plano, b.codigo_plano,
        b.acomodacao, b.segmentacao, b.valor_medico, b.valor_odonto, b.carencia,
      ]);
  }
  return planilha(
    [
      {
        nome: "Orçamentos",
        colunas: [
          { titulo: "Orçamento", largura: 12 }, { titulo: "Data status", tipo: "data" }, { titulo: "Data envio", tipo: "data" }, { titulo: "Vigência", tipo: "data" },
          { titulo: "Vencimento", largura: 12 }, { titulo: "Status", largura: 14 }, { titulo: "Cód. praça" }, { titulo: "Praça", largura: 20 },
          { titulo: "Supervisor", largura: 22 }, { titulo: "Vendedor", largura: 30 }, { titulo: "Cód. vendedor", largura: 14 }, { titulo: "Tipo contratante", largura: 22 },
          { titulo: "Contratante", largura: 34 }, { titulo: "CPF contratante", largura: 16 }, { titulo: "Celular", largura: 16 }, { titulo: "E-mail", largura: 28 },
          { titulo: "Cidade/UF", largura: 20 }, { titulo: "Plano", largura: 34 }, { titulo: "Vidas", tipo: "numero", largura: 8 },
          { titulo: "Valor planos", tipo: "moeda", largura: 14 }, { titulo: "Desconto", tipo: "moeda" }, { titulo: "Taxa adesão", tipo: "moeda" },
          { titulo: "Valor total", tipo: "moeda", largura: 14 },
        ],
        linhas: orc,
      },
      {
        nome: "Beneficiários",
        colunas: [
          { titulo: "Orçamento", largura: 12 }, { titulo: "Data status", tipo: "data" }, { titulo: "Cód. praça" }, { titulo: "Praça", largura: 20 },
          { titulo: "Supervisor", largura: 22 }, { titulo: "Vendedor", largura: 30 }, { titulo: "Contratante", largura: 34 }, { titulo: "Tipo", largura: 12 },
          { titulo: "Beneficiário", largura: 34 }, { titulo: "CPF", largura: 16 }, { titulo: "Nascimento", tipo: "data" }, { titulo: "Idade", tipo: "numero", largura: 8 },
          { titulo: "Sexo", largura: 8 }, { titulo: "Plano", largura: 34 }, { titulo: "Cód. plano" }, { titulo: "Acomodação", largura: 16 },
          { titulo: "Segmentação", largura: 22 }, { titulo: "Valor médico", tipo: "moeda", largura: 14 }, { titulo: "Valor odonto", tipo: "moeda", largura: 14 },
          { titulo: "Carência", largura: 16 },
        ],
        linhas: benef,
      },
    ],
    nomeArquivo("Individual", q.get("de"), q.get("ate"))
  );
}
