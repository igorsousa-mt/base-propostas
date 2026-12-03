import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { isRobot } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

export const runtime = "nodejs";
// Sessão do navegador do robô DocuSign (cookies), guardada criptografada — evita pedir código a cada execução.
const chave = () => crypto.createHash("sha256").update(`docusign::${process.env.SESSION_SECRET || process.env.INGEST_TOKEN}`).digest();

export async function GET(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  await ensureSchema();
  const [r] = await sql`SELECT valor FROM meta WHERE chave = 'docusign_sessao'`;
  if (!r) return NextResponse.json({ state: null });
  try {
    const { iv, tag, dado } = r.valor as { iv: string; tag: string; dado: string };
    const d = crypto.createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    const txt = Buffer.concat([d.update(Buffer.from(dado, "base64")), d.final()]).toString("utf8");
    return NextResponse.json({ state: JSON.parse(txt) });
  } catch {
    return NextResponse.json({ state: null });
  }
}

export async function POST(req: Request) {
  if (!isRobot(req)) return NextResponse.json({ error: "token inválido" }, { status: 401 });
  await ensureSchema();
  const { state } = await req.json();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", chave(), iv);
  const dado = Buffer.concat([c.update(JSON.stringify(state), "utf8"), c.final()]);
  const valor = { iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), dado: dado.toString("base64") };
  await sql`INSERT INTO meta (chave, valor, atualizado) VALUES ('docusign_sessao', ${JSON.stringify(valor)}, now())
    ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado = now()`;
  return NextResponse.json({ ok: true });
}
