// Acesso direto (HTTP) ao portal Planium/GNDI — sem navegador.
const SVC = "https://v25-svc.planium.io/prod2/svc";
const FQDN = "gndi.planium.io";

export type Conta = { filial: string; praca: string; login: string; senha: string };
export type PortalProp = {
  propostaID: number;
  oper_propnum: string;
  status: string;
  date_sig: string | null;
  date_vigencia: string | null;
  contratante_nome: string;
  datacriacao: string;
};

export class SessaoExpirada extends Error {}

export function contas(txt: string): Conta[] {
  const out: Conta[] = [];
  const vistos = new Set<string>();
  for (const raw of txt.split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t.length < 4 || /^FILIAL$/i.test(t[0])) continue;
    const c = { filial: t[0], praca: t.slice(1, -2).join(" "), login: t[t.length - 2], senha: t[t.length - 1] };
    if (vistos.has(c.login)) continue;
    vistos.add(c.login);
    out.push(c);
  }
  return out;
}

async function post(path: string, body: unknown, sessao?: string) {
  const headers: Record<string, string> = { "content-type": "application/json;charset=utf-8", "planium-dnv-fqdn": FQDN, accept: "application/json" };
  if (sessao) headers["planium-dnv-session"] = sessao;
  const r = await fetch(SVC + path, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store" });
  const j = await r.json().catch(() => null);
  if (j?.retcode === -99) throw new SessaoExpirada(j?.message || "sessão expirada");
  return { j, sessaoNova: r.headers.get("planium-dnv-session") };
}

export async function entrar(c: Conta): Promise<string> {
  const { j, sessaoNova } = await post("/admin/login.api", { action: "login", user: c.login, password: c.senha, tipo: "*" });
  if (!sessaoNova || j?.retcode !== 0) throw new Error(`login falhou (${j?.retcode ?? "?"} ${String(j?.message || "").slice(0, 80)})`);
  return sessaoNova;
}

export async function listarEnviadas(sessao: string): Promise<PortalProp[]> {
  const { j } = await post("/portalvenda/portal.api", { action: "getpropostas", tipo: "finalizadas" }, sessao);
  if (!Array.isArray(j?.result?.propostas)) throw new Error(`lista inválida (${j?.retcode} ${String(j?.message || "").slice(0, 80)})`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return j.result.propostas.map((p: any) => ({
    propostaID: Number(p.propostaID), oper_propnum: String(p.oper_propnum || ""), status: p.status, date_sig: p.date_sig,
    date_vigencia: p.date_vigencia, contratante_nome: p.contratante_nome, datacriacao: p.datacriacao,
  }));
}

export async function urlPdf(sessao: string, propostaID: number): Promise<string> {
  const { j } = await post("/common/s3.api", { action: "gets3url", tipo: "proposta", propnum: propostaID }, sessao);
  if (!j?.s3url) throw new Error(`sem URL do PDF (${j?.retcode} ${String(j?.message || "").slice(0, 80)})`);
  return j.s3url;
}
