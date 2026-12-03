import { NextResponse } from "next/server";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

// Código de verificação do DocuSign: o robô pede, a pessoa digita no site, o robô usa.
type Estado = { status: "aguardando" | "informado" | "usado"; pedido_em?: string; codigo?: string; destino?: string };

async function ler(): Promise<Estado | null> {
  const [r] = await sql`SELECT valor FROM meta WHERE chave = 'docusign_codigo'`;
  return (r?.valor as Estado) || null;
}
async function gravar(e: Estado) {
  await sql`INSERT INTO meta (chave, valor, atualizado) VALUES ('docusign_codigo', ${JSON.stringify(e)}, now())
    ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado = now()`;
}

export async function GET(req: Request) {
  await ensureSchema();
  const e = await ler();
  // pedido vale por 20 minutos
  const vivo = e?.status === "aguardando" && e.pedido_em && Date.now() - Date.parse(e.pedido_em) < 20 * 60e3;
  if (isRobot(req)) return NextResponse.json(e || {});
  return NextResponse.json({ aguardando: !!vivo, destino: vivo ? e?.destino || "" : "" });
}

export async function POST(req: Request) {
  await ensureSchema();
  const body = await req.json();
  if (isRobot(req)) {
    if (body.pedir) await gravar({ status: "aguardando", pedido_em: new Date().toISOString(), destino: body.destino || "" });
    if (body.usado) await gravar({ status: "usado" });
    return NextResponse.json({ ok: true });
  }
  const codigo = String(body.codigo || "").replace(/\s/g, "");
  if (!/^[A-Za-z0-9]{4,10}$/.test(codigo)) return NextResponse.json({ error: "código inválido" }, { status: 400 });
  const e = await ler();
  if (e?.status !== "aguardando") return NextResponse.json({ error: "o robô não está aguardando código agora" }, { status: 409 });
  await gravar({ ...e, status: "informado", codigo });
  return NextResponse.json({ ok: true });
}
