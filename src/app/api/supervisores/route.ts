import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";

// Lista de vendedores (da base) com o supervisor vinculado.
export async function GET() {
  await ensureSchema();
  const rows = await sql`
    SELECT p.vendedor_nome AS vendedor, count(*)::int AS propostas,
      array_agg(DISTINCT p.praca_codigo) FILTER (WHERE p.praca_codigo IS NOT NULL) AS pracas,
      max(p.data_proposta)::text AS ultima, vs.supervisor
    FROM propostas p LEFT JOIN vendedor_supervisor vs ON vs.vendedor_nome = p.vendedor_nome
    WHERE COALESCE(p.vendedor_nome, '') <> ''
    GROUP BY p.vendedor_nome, vs.supervisor
    ORDER BY p.vendedor_nome`;
  return NextResponse.json(rows);
}

// Vincula/desvincula: { itens: [{ vendedor, supervisor }] } — supervisor vazio remove o vínculo.
export async function POST(req: Request) {
  await ensureSchema();
  const { itens } = (await req.json()) as { itens: { vendedor: string; supervisor: string }[] };
  let n = 0;
  for (const it of itens || []) {
    const v = (it.vendedor || "").trim().toUpperCase().replace(/\s+/g, " ");
    const s = (it.supervisor || "").trim().toUpperCase().replace(/\s+/g, " ");
    if (!v) continue;
    if (!s) await sql`DELETE FROM vendedor_supervisor WHERE vendedor_nome = ${v}`;
    else await sql`INSERT INTO vendedor_supervisor (vendedor_nome, supervisor) VALUES (${v}, ${s})
      ON CONFLICT (vendedor_nome) DO UPDATE SET supervisor = EXCLUDED.supervisor, atualizado = now()`;
    n++;
  }
  return NextResponse.json({ ok: true, atualizados: n });
}
