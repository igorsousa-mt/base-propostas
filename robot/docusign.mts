/**
 * Robô DocuSign → base de PIM.
 * Lê os envelopes CONCLUÍDOS da conta pela API oficial do DocuSign (JWT), baixa o PDF combinado,
 * lê com o mesmo leitor das propostas, salva no Drive (mesmo padrão de nome/pasta) e grava na base.
 *
 * Secrets: DOCUSIGN_KEY (integration key), DOCUSIGN_USER (user id), DOCUSIGN_PRIVATE_KEY (RSA),
 *          opcional DOCUSIGN_ACCOUNT (account id) · DOCUSIGN_AUTH = account.docusign.com | account-d.docusign.com
 * Opcionais: DIAS (rotina, padrão 15) · DESDE=aaaa-mm-dd (carga histórica) · LIMITE · TESTE=1 (só lista, não grava)
 */
import crypto from "node:crypto";
import { getDocumentProxy } from "unpdf";
import { extractPages, parseProposta, type Proposta } from "../src/lib/parser";
import { praca } from "../src/lib/pracas";

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const KEY = process.env.DOCUSIGN_KEY || "";
const USER = process.env.DOCUSIGN_USER || "";
// aceita a chave colada com quebras de linha, com "\n" literais ou tudo numa linha só
function pem(bruto: string) {
  const t = bruto.replace(/\\n/g, "\n").trim();
  const m = t.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return t;
  const corpo = m[2].replace(/\s+/g, "");
  return `-----BEGIN ${m[1]}-----\n${corpo.match(/.{1,64}/g)!.join("\n")}\n-----END ${m[1]}-----\n`;
}
const PK = pem(process.env.DOCUSIGN_PRIVATE_KEY || "");
const AUTH = (process.env.DOCUSIGN_AUTH || "account.docusign.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
const CONTA = process.env.DOCUSIGN_ACCOUNT || "";
const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const TOKEN = process.env.INGEST_TOKEN || "";
const DRIVE_URL = process.env.DRIVE_WEBAPP_URL || "";
const DRIVE_SECRET = process.env.DRIVE_SECRET || "";
const DIAS = Number(process.env.DIAS || 15);
const DESDE = process.env.DESDE || "";
const LIMITE = Number(process.env.LIMITE || 0) || Infinity;
const TESTE = !!process.env.TESTE;
const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const resumo = { listados: 0, novos: 0, salvos: 0, repetidos: 0, ignorados: 0, erros: [] as string[], avisos: [] as string[] };

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function token() {
  const agora = Math.floor(Date.now() / 1000);
  const corpo = { iss: KEY, sub: USER, aud: AUTH, iat: agora, exp: agora + 3600, scope: "signature impersonation" };
  const unsigned = `${b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64u(JSON.stringify(corpo))}`;
  const assinatura = crypto.createSign("RSA-SHA256").update(unsigned).sign(PK);
  const r = await fetch(`https://${AUTH}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64u(assinatura)}` }),
  });
  const j = await r.json();
  if (!r.ok) {
    if (j.error === "consent_required")
      throw new Error(`Falta autorizar o app (uma vez só). Abra: https://${AUTH}/oauth/auth?response_type=code&scope=signature%20impersonation&client_id=${KEY}&redirect_uri=${encodeURIComponent(SITE || "https://base-propostas.vercel.app")}`);
    throw new Error(`login DocuSign: ${j.error || r.status} ${j.error_description || ""}`);
  }
  return j.access_token as string;
}

async function ds(tk: string, url: string, binario = false) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { authorization: `Bearer ${tk}`, accept: binario ? "application/pdf" : "application/json" } });
    if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 5000 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`DocuSign ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return binario ? new Uint8Array(await r.arrayBuffer()) : r.json();
  }
  throw new Error("DocuSign indisponível");
}

async function site(path: string, body?: unknown) {
  const r = await fetch(SITE + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function drive(body: Record<string, unknown>) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(DRIVE_URL, { method: "POST", body: JSON.stringify({ ...body, secret: DRIVE_SECRET }), redirect: "follow" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      return j;
    } catch (e) {
      if (i === 2) throw e;
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
}

async function ler(buf: Uint8Array) {
  const pdf = await getDocumentProxy(buf);
  try {
    return parseProposta(await extractPages(pdf));
  } finally {
    await pdf.cleanup().catch(() => {});
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

function nomeArquivo(p: Proposta) {
  const nome = (p.razao_social || p.responsavel_nome || "SEM NOME").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  const dt = new Date((p.data_proposta || new Date().toISOString()).slice(0, 10) + "T12:00:00");
  return `${p.numero_proposta} - ${nome} - ${MESES[dt.getMonth()]}_${dt.getFullYear()}.pdf`;
}

type Env = { envelopeId: string; emailSubject?: string; completedDateTime?: string; status: string };

async function main() {
  if (!KEY || !USER || !PK) {
    console.log("DocuSign ainda não configurado (faltam os secrets DOCUSIGN_KEY / DOCUSIGN_USER / DOCUSIGN_PRIVATE_KEY). Nada a fazer.");
    return;
  }
  // diagnóstico sem expor a chave
  const tipo = PK.match(/-----BEGIN ([A-Z ]+)-----/)?.[1] || "sem cabeçalho BEGIN";
  log(`chave: ${tipo} · ${PK.length} caracteres · integration key termina em …${KEY.slice(-4)} · user …${USER.slice(-4)} · ${AUTH}`);
  if (/PUBLIC/.test(tipo)) throw new Error("O secret DOCUSIGN_PRIVATE_KEY recebeu a chave PÚBLICA — precisa ser a PRIVADA (BEGIN RSA PRIVATE KEY).");
  try { crypto.createPrivateKey(PK); } catch (e) { throw new Error(`A chave privada não pôde ser lida (${(e as Error).message}). Cole de novo o bloco inteiro, com as linhas BEGIN e END.`); }
  const tk = await token();
  const info = await ds(tk, `https://${AUTH}/oauth/userinfo`);
  const contas = info.accounts as { account_id: string; is_default: boolean; base_uri: string; account_name: string }[];
  const conta = contas.find((c) => c.account_id === CONTA) || contas.find((c) => c.is_default) || contas[0];
  log(`conta: ${conta.account_name} (${conta.account_id})`);
  const api = `${conta.base_uri}/restapi/v2.1/accounts/${conta.account_id}`;

  const desde = DESDE || new Date(Date.now() - DIAS * 86400e3).toISOString().slice(0, 10);
  const envs: Env[] = [];
  for (let pos = 0; ; ) {
    const q = new URLSearchParams({ from_date: desde, from_to_status: "completed", status: "completed", count: "100", start_position: String(pos), order_by: "completed", order: "desc" });
    const j = await ds(tk, `${api}/envelopes?${q}`);
    envs.push(...((j.envelopes || []) as Env[]));
    const total = Number(j.totalSetSize || 0);
    pos += Number(j.resultSetSize || 0);
    if (!j.resultSetSize || pos >= total) break;
  }
  resumo.listados = envs.length;
  log(`${envs.length} envelopes concluídos desde ${desde}`);
  if (TESTE) {
    envs.slice(0, 10).forEach((e) => log(e.envelopeId, e.completedDateTime, e.emailSubject));
    // chamadas de teste exigidas pelo Go-Live (≥ 20 chamadas bem-sucedidas na conta de desenvolvedor)
    let ok = 0;
    for (let i = 0; i < 25; i++) {
      await ds(tk, `${api}/envelopes?${new URLSearchParams({ from_date: desde, status: "completed", count: "10" })}`);
      ok++;
      await new Promise((r) => setTimeout(r, 1500));
    }
    log(`${ok} chamadas de teste OK`);
    return;
  }

  const ja = (await site("/api/existing?docusign=1")) as { numeros: string[]; envelopes: string[] };
  const numeros = new Set(ja.numeros);
  const vistos = new Set(ja.envelopes);
  const novos = envs.filter((e) => !vistos.has(e.envelopeId)).slice(0, LIMITE === Infinity ? undefined : LIMITE);
  resumo.novos = novos.length;
  log(`${novos.length} novos para ler`);

  for (const e of novos) {
    const assunto = (e.emailSubject || "").slice(0, 200);
    try {
      const buf = await ds(tk, `${api}/envelopes/${e.envelopeId}/documents/combined?certificate=true`, true) as Uint8Array;
      const p = await ler(buf.slice());
      if (!p.numero_proposta || /empresa não encontrada/i.test(p.avisos.join(" "))) {
        resumo.ignorados++;
        await site("/api/ingest", { docusignVistos: [{ envelope_id: e.envelopeId, situacao: "nao_e_pim", assunto }] });
        log(`ignorado (não parece proposta PIM): ${assunto}`);
        continue;
      }
      if (numeros.has(p.numero_proposta)) {
        resumo.repetidos++;
        await site("/api/ingest", { docusignVistos: [{ envelope_id: e.envelopeId, situacao: "ja_na_base", numero_proposta: p.numero_proposta, assunto }] });
        log(`${p.numero_proposta} já está na base — não duplicado`);
        continue;
      }
      if (p.avisos.length) resumo.avisos.push(`${p.numero_proposta}: ${p.avisos.join("; ")}`);
      const nome = nomeArquivo(p);
      const up = await drive({ action: "upload", pasta: praca(p.praca_codigo).pasta, nome, numero: p.numero_proposta, base64: Buffer.from(buf).toString("base64") });
      const r = await site("/api/ingest", {
        propostas: [{ dados: p, origem: "docusign", envelope_id: e.envelopeId, status: "assinada", drive_file_id: up.id, drive_url: up.url, arquivo_nome: nome }],
        docusignVistos: [{ envelope_id: e.envelopeId, situacao: "gravada", numero_proposta: p.numero_proposta, assunto }],
      });
      if (r.erros?.length) throw new Error(r.erros.join("; "));
      numeros.add(p.numero_proposta);
      resumo.salvos++;
      log(`✔ ${p.numero_proposta} · ${p.razao_social} · praça ${p.praca_codigo} · ${p.total_vidas} vidas`);
    } catch (err) {
      resumo.erros.push(`${assunto || e.envelopeId}: ${(err as Error).message}`);
      log(`✖ ${assunto}: ${(err as Error).message}`);
    }
  }
}

main()
  .catch((e) => { resumo.erros.push((e as Error).message); console.error(e); process.exitCode = 1; })
  .finally(async () => {
    console.log(JSON.stringify(resumo, null, 1));
    if (SITE && TOKEN && KEY && !TESTE) await site("/api/ingest", { execucaoDocusign: { ...resumo, erros: resumo.erros.length } }).catch(() => {});
    const f = process.env.GITHUB_STEP_SUMMARY;
    if (f) (await import("node:fs")).appendFileSync(f, `### Robô DocuSign\n- listados: ${resumo.listados} · novos: ${resumo.novos} · gravados: **${resumo.salvos}** · já na base: ${resumo.repetidos} · não PIM: ${resumo.ignorados}\n${resumo.erros.map((x) => `- ❌ ${x}`).join("\n")}\n`);
  });
