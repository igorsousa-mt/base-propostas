import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";
import type { Individual } from "@/lib/individual";

export const maxDuration = 60;

type Item = {
  dados: Individual;
  praca_codigo: string;
  vendedor_codigo: string;
  vendedor_nome: string;
  status: string;
  data_status: string | null; // dd/mm/aaaa
  data_envio: string | null;
  vencimento: string | null;
  vigencia: string | null;
};
const iso = (s?: string | null) => {
  const m = (s || "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

export async function POST(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  await ensureSchema();
  const body = (await req.json()) as { itens?: Item[]; execucao?: unknown; corrigirAmbulatorial?: boolean };
  let n = 0;
  const erros: string[] = [];
  for (const it of body.itens || []) {
    try {
      const d = it.dados;
      const vend = (it.vendedor_nome || "").trim().replace(/\s+/g, " ").toUpperCase();
      const vendedorNome = vend ? ((await sql`SELECT canonico FROM vendedor_alias WHERE alias = ${vend}`)[0]?.canonico || vend) : null;
      const planoPrincipal = d.beneficiarios[0]?.plano || d.contratante.plano;
      const valor = d.valor_liquido ?? d.beneficiarios.reduce((a, b) => a + (b.valor_medico || 0) + (b.valor_odonto || 0), 0);
      await sql`INSERT INTO individuais (orcamento, praca_codigo, vendedor_codigo, vendedor_nome, tipo_contratante, contratante, status,
          data_status, data_envio, vencimento, vigencia, plano, vidas, valor_total, dados)
        VALUES (${d.orcamento}, ${it.praca_codigo}, ${it.vendedor_codigo || null}, ${vendedorNome}, ${d.tipo_contratante},
          ${d.contratante.nome || null}, ${it.status}, ${iso(it.data_status)}, ${iso(it.data_envio)}, ${it.vencimento || null}, ${it.vigencia || null},
          ${planoPrincipal || null}, ${d.vidas}, ${valor}, ${JSON.stringify(d)})
        ON CONFLICT (orcamento) DO UPDATE SET praca_codigo = EXCLUDED.praca_codigo, vendedor_codigo = EXCLUDED.vendedor_codigo,
          vendedor_nome = EXCLUDED.vendedor_nome, tipo_contratante = EXCLUDED.tipo_contratante, contratante = EXCLUDED.contratante,
          status = EXCLUDED.status, data_status = EXCLUDED.data_status, data_envio = EXCLUDED.data_envio, vencimento = EXCLUDED.vencimento,
          vigencia = EXCLUDED.vigencia, plano = EXCLUDED.plano, vidas = EXCLUDED.vidas, valor_total = EXCLUDED.valor_total,
          dados = EXCLUDED.dados, updated_at = now()`;
      n++;
    } catch (e) {
      erros.push(`${it?.dados?.orcamento}: ${(e as Error).message}`);
    }
  }
  // correção única: titulares de plano ambulatorial (acomodação "SEM DIREITO") gravados sem vida
  let corrigidos = 0;
  if ((body as { corrigirAmbulatorial?: boolean }).corrigirAmbulatorial) {
    const r = await sql`UPDATE individuais SET
        dados = jsonb_set(jsonb_set(dados, '{beneficiarios}',
          jsonb_build_array((dados->'contratante') - 'endereco' - 'bairro' - 'cep' - 'cidade' - 'uf' - 'celular' - 'telefone' - 'email' - 'cod_cadastro' || '{"tipo":"TITULAR"}'::jsonb) || COALESCE(dados->'beneficiarios', '[]'::jsonb)),
          '{avisos}', '[]'::jsonb),
        updated_at = now()
      WHERE tipo_contratante = 'BENEFICIARIO' AND dados->'contratante'->>'plano' NOT ILIKE '%SEM DIREITO%'
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(dados->'beneficiarios') b WHERE b->>'tipo' = 'TITULAR')
      RETURNING orcamento`;
    await sql`UPDATE individuais SET vidas = jsonb_array_length(dados->'beneficiarios'),
        dados = jsonb_set(dados, '{vidas}', to_jsonb(jsonb_array_length(dados->'beneficiarios'))),
        plano = COALESCE(dados->'beneficiarios'->0->>'plano', plano)
      WHERE orcamento = ANY(${r.map((x) => x.orcamento)})`;
    corrigidos = r.length;
  }
  if (body.execucao) {
    await sql`INSERT INTO meta (chave, valor, atualizado) VALUES ('ultima_execucao_individual', ${JSON.stringify(body.execucao)}, now())
      ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado = now()`;
  }
  return NextResponse.json({ ok: true, salvos: n, erros, corrigidos });
}
