import { neon } from "@neondatabase/serverless";
import type { Proposta } from "./parser";
import { praca } from "./pracas";

export const sql = neon(process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.STORAGE_URL || process.env.DATABASE_URL_UNPOOLED || "postgres://invalid");

let ready: Promise<unknown> | null = null;
export function ensureSchema() {
  ready ||= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS propostas (
      id serial PRIMARY KEY,
      numero_proposta text UNIQUE NOT NULL,
      planium_id bigint UNIQUE,
      origem text NOT NULL DEFAULT 'planium',
      praca_codigo text,
      praca_nome text,
      vendedor_codigo text,
      vendedor_nome text,
      corretora_nome text,
      data_proposta date,
      data_vigencia date,
      status text,
      cnpj text,
      razao_social text,
      titular text,
      total_vidas int,
      valor_total numeric(12,2),
      dados jsonb NOT NULL,
      drive_file_id text,
      drive_url text,
      arquivo_nome text,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS propostas_data_idx ON propostas (data_proposta DESC)`;
    await sql`ALTER TABLE propostas ADD COLUMN IF NOT EXISTS envelope_id text UNIQUE`;
    // data em que a Hapvida cadastrou/processou a venda (é ela que conta para o mês) e código da empresa na Hapvida
    await sql`ALTER TABLE propostas ADD COLUMN IF NOT EXISTS data_cadastro date`;
    await sql`ALTER TABLE propostas ADD COLUMN IF NOT EXISTS codigo_hapvida text`;
    // envelopes do DocuSign já analisados (gravados, repetidos ou que não são PIM) — para não baixar de novo
    await sql`CREATE TABLE IF NOT EXISTS docusign_vistos (
      envelope_id text PRIMARY KEY,
      situacao text,
      numero_proposta text,
      assunto text,
      visto_em timestamptz DEFAULT now()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS propostas_praca_idx ON propostas (praca_codigo)`;
    await sql`CREATE INDEX IF NOT EXISTS propostas_vend_idx ON propostas (vendedor_codigo)`;
    await sql`CREATE TABLE IF NOT EXISTS individuais (
      orcamento text PRIMARY KEY,
      praca_codigo text,
      vendedor_codigo text,
      vendedor_nome text,
      tipo_contratante text,
      contratante text,
      status text,
      data_status date,
      data_envio date,
      vencimento text,
      vigencia text,
      plano text,
      vidas int,
      valor_total numeric(12,2),
      dados jsonb NOT NULL,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    )`;
    await sql`CREATE INDEX IF NOT EXISTS individuais_data_idx ON individuais (data_status DESC)`;
    await sql`CREATE TABLE IF NOT EXISTS vendedor_supervisor (vendedor_nome text PRIMARY KEY, supervisor text NOT NULL, atualizado timestamptz DEFAULT now())`;
    // mesmo vendedor escrito de jeitos diferentes → nome único
    await sql`CREATE TABLE IF NOT EXISTS vendedor_alias (alias text PRIMARY KEY, canonico text NOT NULL)`;
    // ajustes manuais por proposta (campo ilegível no PDF etc.) — valem por cima do que o robô ler
    await sql`CREATE TABLE IF NOT EXISTS propostas_ajustes (numero_proposta text PRIMARY KEY, campos jsonb NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS meta (chave text PRIMARY KEY, valor jsonb, atualizado timestamptz DEFAULT now())`;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export type Ingest = {
  dados: Proposta;
  origem?: "planium" | "manual" | "drive" | "docusign";
  envelope_id?: string | null;
  planium_id?: number | null;
  status?: string | null;
  data_vigencia?: string | null;
  data_proposta?: string | null;
  drive_file_id?: string | null;
  drive_url?: string | null;
  arquivo_nome?: string | null;
};

const d = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

export async function upsertProposta(i: Ingest) {
  await ensureSchema();
  const aj = (await sql`SELECT campos FROM propostas_ajustes WHERE numero_proposta = ${i.dados.numero_proposta}`)[0]?.campos;
  const p = aj ? { ...i.dados, ...aj } : i.dados;
  const vend = (p.vendedor_nome || "").trim().replace(/\s+/g, " ").toUpperCase();
  const vendedorNome = vend ? ((await sql`SELECT canonico FROM vendedor_alias WHERE alias = ${vend}`)[0]?.canonico || vend) : null;
  if (!p.numero_proposta) throw new Error("numero_proposta ausente");
  const titular = p.beneficiarios[0]?.nome || p.responsavel_nome || p.razao_social;
  const pr = praca(p.praca_codigo);
  // mesma proposta do portal gravada antes com outro número: fica só a versão atual
  if (i.planium_id) await sql`DELETE FROM propostas WHERE planium_id = ${i.planium_id} AND numero_proposta <> ${p.numero_proposta}`;
  const rows = await sql`
    INSERT INTO propostas (numero_proposta, planium_id, envelope_id, origem, praca_codigo, praca_nome, vendedor_codigo, vendedor_nome,
      corretora_nome, data_proposta, data_vigencia, status, cnpj, razao_social, titular, total_vidas, valor_total, dados,
      drive_file_id, drive_url, arquivo_nome)
    VALUES (${p.numero_proposta}, ${i.planium_id ?? null}, ${i.envelope_id ?? null}, ${i.origem || "planium"}, ${p.praca_codigo || null}, ${pr.nome},
      ${p.vendedor_codigo || null}, ${vendedorNome}, ${p.corretora_nome || null},
      ${d(i.data_proposta) || d(p.data_proposta)}, ${d(i.data_vigencia) || d(p.data_vigencia)}, ${i.status ?? null}, ${p.cnpj || null},
      ${p.razao_social || null}, ${titular || null}, ${p.total_vidas}, ${p.valor_total}, ${JSON.stringify(p)},
      ${i.drive_file_id ?? null}, ${i.drive_url ?? null}, ${i.arquivo_nome ?? null})
    ON CONFLICT (numero_proposta) DO UPDATE SET
      planium_id = COALESCE(EXCLUDED.planium_id, propostas.planium_id),
      envelope_id = COALESCE(EXCLUDED.envelope_id, propostas.envelope_id),
      origem = CASE WHEN EXCLUDED.planium_id IS NOT NULL THEN 'planium' ELSE propostas.origem END,
      praca_codigo = EXCLUDED.praca_codigo, praca_nome = EXCLUDED.praca_nome,
      vendedor_codigo = EXCLUDED.vendedor_codigo, vendedor_nome = EXCLUDED.vendedor_nome,
      corretora_nome = EXCLUDED.corretora_nome,
      data_proposta = COALESCE(EXCLUDED.data_proposta, propostas.data_proposta),
      data_vigencia = COALESCE(EXCLUDED.data_vigencia, propostas.data_vigencia),
      status = COALESCE(EXCLUDED.status, propostas.status),
      cnpj = EXCLUDED.cnpj, razao_social = EXCLUDED.razao_social, titular = EXCLUDED.titular,
      total_vidas = EXCLUDED.total_vidas, valor_total = EXCLUDED.valor_total, dados = EXCLUDED.dados,
      drive_file_id = COALESCE(EXCLUDED.drive_file_id, propostas.drive_file_id),
      drive_url = COALESCE(EXCLUDED.drive_url, propostas.drive_url),
      arquivo_nome = COALESCE(EXCLUDED.arquivo_nome, propostas.arquivo_nome),
      updated_at = now()
    RETURNING id`;
  return rows[0]?.id as number;
}
