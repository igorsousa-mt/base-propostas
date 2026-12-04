import { NextResponse } from "next/server";
import { ensureSchema, sql, upsertProposta, type Ingest } from "@/lib/db";
import { praca } from "@/lib/pracas";
import { data, nomeArquivo, planilha } from "@/lib/excel";
import type { Beneficiario, Plano } from "@/lib/parser";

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
  if (q.get("de")) conds.push(`COALESCE(data_cadastro, data_proposta) >= ${p(q.get("de"))}::date`);
  if (q.get("ate")) conds.push(`COALESCE(data_cadastro, data_proposta) <= ${p(q.get("ate"))}::date`);
  const where = conds.join(" AND ");

  if (q.get("formato") === "xlsx") return exportar(where, params, new URL(req.url).origin, q);

  const page = Math.max(1, Number(q.get("page") || 1));
  const size = Math.min(200, Math.max(10, Number(q.get("size") || 50)));

  const [rows, tot, facets, meta] = await Promise.all([
    sql.query(
      `SELECT id, numero_proposta, planium_id, origem, praca_codigo, praca_nome, vendedor_codigo, vendedor_nome, corretora_nome,
          to_char(COALESCE(data_cadastro, data_proposta),'YYYY-MM-DD') AS data_proposta, to_char(data_proposta,'YYYY-MM-DD') AS data_assinatura, to_char(data_cadastro,'YYYY-MM-DD') AS data_cadastro, codigo_hapvida, to_char(data_vigencia,'YYYY-MM-DD') AS data_vigencia, status, cnpj,
          razao_social, titular, total_vidas, valor_total::float AS valor_total, dados, drive_file_id IS NOT NULL AS tem_pdf,
          (SELECT supervisor FROM vendedor_supervisor vs WHERE vs.vendedor_nome = propostas.vendedor_nome) AS supervisor
        FROM propostas WHERE ${where}
        ORDER BY COALESCE(data_cadastro, data_proposta) DESC NULLS LAST, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`,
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

// Exporta em Excel tudo o que está filtrado (sem paginação): aba de propostas + aba de beneficiários.
async function exportar(where: string, params: unknown[], origin: string, q: URLSearchParams) {
  const rows = await sql.query(
    `SELECT id, numero_proposta, origem, praca_codigo, vendedor_codigo, vendedor_nome, corretora_nome,
        to_char(COALESCE(data_cadastro, data_proposta),'YYYY-MM-DD') AS data_proposta, to_char(data_proposta,'YYYY-MM-DD') AS data_assinatura, to_char(data_cadastro,'YYYY-MM-DD') AS data_cadastro, codigo_hapvida, to_char(data_vigencia,'YYYY-MM-DD') AS data_vigencia, status, cnpj,
        razao_social, total_vidas, valor_total::float AS valor_total, dados, drive_file_id IS NOT NULL AS tem_pdf,
        (SELECT supervisor FROM vendedor_supervisor vs WHERE vs.vendedor_nome = propostas.vendedor_nome) AS supervisor
      FROM propostas WHERE ${where} ORDER BY COALESCE(data_cadastro, data_proposta) DESC NULLS LAST, id DESC`,
    params
  );
  const props: unknown[][] = [];
  const benef: unknown[][] = [];
  for (const r of rows) {
    const d = r.dados || {};
    const planos = (d.planos || []) as Plano[];
    const saude = planos.find((x) => x.tipo === "SAUDE");
    const odonto = planos.filter((x) => x.tipo === "ODONTO").map((x) => x.nome).join(" / ");
    const pr = praca(r.praca_codigo);
    props.push([
      r.numero_proposta, data(r.data_proposta), data(r.data_vigencia), r.status, r.praca_codigo, pr.nome, r.supervisor, r.vendedor_nome,
      r.vendedor_codigo, r.corretora_nome, r.cnpj, r.razao_social, saude?.nome, saude?.reg_ans, saude?.segmentacao, saude?.coparticipacao,
      saude?.acomodacao, saude?.abrangencia, odonto, r.total_vidas, r.valor_total, d.responsavel_nome, d.responsavel_telefone,
      d.responsavel_email, [d.cidade, d.uf].filter(Boolean).join("/"), r.origem === "manual" ? "Anexo manual" : r.origem === "docusign" ? "DocuSign" : "Planium",
      r.tem_pdf ? `${origin}/api/pdf/${r.id}` : null, data(r.data_assinatura), data(r.data_cadastro), r.codigo_hapvida,
    ]);
    const regs = new Map(planos.map((x) => [x.reg_ans, x.nome]));
    for (const b of (d.beneficiarios || []) as Beneficiario[])
      benef.push([
        r.numero_proposta, data(r.data_proposta), r.status, r.praca_codigo, pr.nome, r.supervisor, r.vendedor_nome, r.cnpj, r.razao_social,
        b.nome, b.cpf, data(b.nascimento), regs.get(b.registro_ans) || saude?.nome, b.registro_ans, b.valor, b.aproveitamento_carencia,
      ]);
  }
  return planilha(
    [
      {
        nome: "Propostas",
        colunas: [
          { titulo: "Nº proposta", largura: 14 }, { titulo: "Data", tipo: "data" }, { titulo: "Vigência", tipo: "data" }, { titulo: "Status", largura: 16 },
          { titulo: "Cód. praça" }, { titulo: "Praça", largura: 20 }, { titulo: "Supervisor", largura: 22 }, { titulo: "Vendedor", largura: 30 },
          { titulo: "Cód. vendedor", largura: 14 }, { titulo: "Corretora", largura: 28 }, { titulo: "CNPJ", largura: 20 }, { titulo: "Razão social", largura: 40 },
          { titulo: "Plano", largura: 34 }, { titulo: "Registro ANS", largura: 14 }, { titulo: "Segmentação", largura: 22 }, { titulo: "Coparticipação", largura: 16 },
          { titulo: "Acomodação", largura: 16 }, { titulo: "Abrangência", largura: 16 }, { titulo: "Odonto", largura: 28 }, { titulo: "Vidas", tipo: "numero", largura: 8 },
          { titulo: "Valor total", tipo: "moeda", largura: 14 }, { titulo: "Responsável", largura: 28 }, { titulo: "Telefone", largura: 16 },
          { titulo: "E-mail", largura: 28 }, { titulo: "Cidade/UF", largura: 20 }, { titulo: "Origem", largura: 14 }, { titulo: "PDF", tipo: "link", largura: 12 },
          { titulo: "Data assinatura", tipo: "data" }, { titulo: "Cadastro Hapvida", tipo: "data" }, { titulo: "Cód. empresa Hapvida", largura: 14 },
        ],
        linhas: props,
      },
      {
        nome: "Beneficiários",
        colunas: [
          { titulo: "Nº proposta", largura: 14 }, { titulo: "Data", tipo: "data" }, { titulo: "Status", largura: 16 }, { titulo: "Cód. praça" },
          { titulo: "Praça", largura: 20 }, { titulo: "Supervisor", largura: 22 }, { titulo: "Vendedor", largura: 30 }, { titulo: "CNPJ", largura: 20 },
          { titulo: "Razão social", largura: 40 }, { titulo: "Beneficiário", largura: 34 }, { titulo: "CPF", largura: 16 }, { titulo: "Nascimento", tipo: "data" },
          { titulo: "Plano", largura: 34 }, { titulo: "Registro ANS", largura: 14 }, { titulo: "Valor", tipo: "moeda" }, { titulo: "Aproveit. carência", largura: 18 },
        ],
        linhas: benef,
      },
    ],
    nomeArquivo("PIM", q.get("de"), q.get("ate"))
  );
}
