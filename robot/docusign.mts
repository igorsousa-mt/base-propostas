/**
 * Robô DocuSign → base de PIM (via login no site, como uma pessoa).
 * Abre "Acordos → Concluído", baixa cada envelope novo com "Combinar todos os PDFs em um único arquivo",
 * lê com o mesmo leitor das propostas, salva no Drive (mesmo padrão) e grava na base.
 *
 * Secrets: DOCUSIGN_EMAIL, DOCUSIGN_SENHA (+ SITE_URL, INGEST_TOKEN, DRIVE_WEBAPP_URL, DRIVE_SECRET)
 * Opcionais: DIAS (rotina, padrão 15) · TUDO=1 (carga histórica: tira o filtro de data) · LIMITE
 * Se o DocuSign pedir código de verificação, o robô avisa no site e espera alguém digitar (até 15 min).
 * A sessão fica guardada (criptografada) para os próximos acessos não pedirem código de novo.
 */
import { chromium, type Page } from "playwright";
import { getDocumentProxy } from "unpdf";
import fs from "node:fs";
import { extractPages, parsePropostas, PRACA_OUTRA_CORRETORA, type Proposta } from "../src/lib/parser";
import { praca } from "../src/lib/pracas";

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const EMAIL = process.env.DOCUSIGN_EMAIL || "";
const SENHA = process.env.DOCUSIGN_SENHA || "";
const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const TOKEN = process.env.INGEST_TOKEN || "";
const DRIVE_URL = process.env.DRIVE_WEBAPP_URL || "";
const DRIVE_SECRET = process.env.DRIVE_SECRET || "";
const DIAS = Number(process.env.DIAS || 15);
const TUDO = !!process.env.TUDO;
const LIMITE = Number(process.env.LIMITE || 0) || Infinity;
const REVER = !!process.env.REVER;
// carga histórica em paralelo: PARTES máquinas, cada uma cuida das páginas pg % PARTES === PARTE
const PARTES = Math.max(1, Number(process.env.PARTES || 1));
const PARTE = Number(process.env.PARTE || 0);
const PARALELO = Number(process.env.PARALELO || 3); // leituras/envios ao Drive simultâneos
const LISTA = "https://apps.docusign.com/send/documents?label=completed";
const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const resumo = { listados: 0, novos: 0, salvos: 0, repetidos: 0, ignorados: 0, erros: [] as string[], avisos: [] as string[] };
fs.mkdirSync("erros", { recursive: true });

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
    return parsePropostas(await extractPages(pdf));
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

const noApp = (page: Page, caminho = "") => { try { const u = new URL(page.url()); return u.hostname === "apps.docusign.com" && u.pathname.startsWith(caminho); } catch { return false; } };
const print = (page: Page, nome: string) => page.screenshot({ path: `erros/${nome}.png`, fullPage: true }).catch(() => {});

// ------------------------------------------------------------------ login
async function campoCodigo(page: Page) {
  const sel = 'input[autocomplete="one-time-code"], input[name*="code" i], input[id*="code" i], input[name*="otp" i], input[inputmode="numeric"], input[placeholder*="code" i], input[placeholder*="código" i]';
  for (const el of [page.locator(sel).first(), page.getByLabel(/Verification Code|C[óo]digo de verifica/i).first()])
    if (await el.isVisible().catch(() => false)) return el;
  if (/Verification Code|C[óo]digo de verifica|Get Code From Your Email/i.test(await page.locator("body").innerText().catch(() => "")))
    return page.locator('input:visible').first();
  return null;
}

async function pedirCodigo(page: Page) {
  const destino = ((await page.locator("body").innerText().catch(() => "")).match(/[\w.*-]+@[\w.*-]+|\(\*+\)[\d\s*-]+|\*{2,}\d{2,4}/)?.[0]) || "";
  await site("/api/docusign/codigo", { pedir: true, destino });
  log(`DocuSign pediu código de verificação (${destino || "e-mail/SMS"}) — aguardando alguém digitar no site…`);
  const fim = Date.now() + 15 * 60e3;
  while (Date.now() < fim) {
    await page.waitForTimeout(10000);
    const e = await site("/api/docusign/codigo");
    if (e.status === "informado" && e.codigo) {
      await site("/api/docusign/codigo", { usado: true });
      return e.codigo as string;
    }
  }
  throw new Error("Ninguém informou o código de verificação do DocuSign em 15 minutos — a próxima execução pede de novo.");
}

async function entrar(page: Page) {
  await page.goto(LISTA, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  if (noApp(page, "/send") && !(await page.locator('input[type="password"], input[type="email"]').first().isVisible().catch(() => false))) {
    log("sessão salva ainda válida");
    return;
  }
  log("fazendo login");
  const email = page.locator('input[type="email"], input[name="email"], #email').first();
  await email.waitFor({ timeout: 30000 });
  await email.fill(EMAIL);
  await page.getByRole("button", { name: /^(avançar|próximo|continuar|next|continue)$/i }).first().click();
  const senha = page.locator('input[type="password"]').first();
  await senha.waitFor({ timeout: 30000 });
  await senha.fill(SENHA);
  await page.getByRole("button", { name: /^(entrar|acessar|fazer login|log in|sign in)$/i }).first().click();
  // código de verificação (só em dispositivo novo)
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(2000);
    if (noApp(page)) break;
    const c = await campoCodigo(page);
    if (c) {
      const codigo = await pedirCodigo(page);
      await c.fill(codigo);
      // "lembrar este dispositivo", se existir
      const lembrar = page.getByLabel(/lembr|remember|confi/i).first();
      if (await lembrar.isVisible().catch(() => false)) await lembrar.check().catch(() => {});
      await page.getByRole("button", { name: /^(verificar|enviar|confirmar|continuar|entrar|verify|submit|continue)$/i }).first().click();
      await page.waitForTimeout(5000);
    }
    // escolha de conta (se o usuário tiver mais de uma)
    const hap = page.getByText(/HAPVIDA ASSISTENCIA MEDICA/i).first();
    if (/select|selecion|account/i.test(page.url()) && (await hap.isVisible().catch(() => false))) await hap.click();
    const err = await page.locator('[role="alert"], .error, [data-qa*="error"]').first().innerText({ timeout: 1000 }).catch(() => "");
    if (/incorret|inválid|invalid|wrong/i.test(err)) throw new Error(`login DocuSign recusado: ${err.slice(0, 120)}`);
  }
  // depois do login o DocuSign às vezes cai no Início (send/home) em vez da lista de concluídos: vai direto para a lista
  if (!noApp(page, "/send/documents")) await page.goto(LISTA, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  if (!noApp(page, "/send")) {
    await print(page, "login");
    throw new Error(`não consegui entrar no DocuSign (parou em ${page.url().split("?")[0]})`);
  }
  log("login ok");
}

// ------------------------------------------------------------------ lista
type Linha = { id: string; nome: string; data: string };

async function linhas(page: Page): Promise<Linha[]> {
  // a lista às vezes demora ou trava: espera, e se não vier recarrega a página (até 3 vezes)
  for (let t = 0; ; t++) {
    try { await page.locator('[data-qa^="manage-envelopes-list.row."]').first().waitFor({ timeout: 60000 }); break; }
    catch (e) {
      if (t >= 2) throw e;
      // se saiu da lista (ex.: caiu no Início), volta para ela; senão recarrega
      if (!noApp(page, "/send/documents")) { log(`fora da lista (${new URL(page.url()).pathname}) — abrindo a lista de concluídos`); await page.goto(LISTA, { waitUntil: "domcontentloaded" }).catch(() => {}); }
      else { log("lista não carregou — recarregando"); await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); }
      await page.waitForTimeout(5000);
    }
  }
  return page.$$eval('[data-qa^="manage-envelopes-list.row."]', (trs) =>
    trs.map((tr) => {
      const id = (tr.getAttribute("data-qa") || "").replace("manage-envelopes-list.row.", "");
      const nome = tr.querySelector(`[data-qa="manage-envelopes-list-row-${id}-name"]`)?.getAttribute("aria-label") || "";
      const data = tr.querySelector(`[data-qa="manage-envelopes-list-row-${id}-datetime-date"]`)?.textContent?.trim() || "";
      return { id, nome, data };
    }),
  );
}

const dataBr = (s: string) => { const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T12:00:00`) : null; };

async function baixar(page: Page, l: Linha): Promise<Uint8Array> {
  const btn = page.locator(`[data-qa="manage-envelopes-list.row.${l.id}"] button[aria-label^="Baixar"], [data-qa="manage-envelopes-list.row.${l.id}"] button:has-text("Baixar")`).first();
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  const dlg = page.getByRole("dialog").filter({ hasText: /download dos arquivos|download/i }).last();
  await dlg.waitFor({ timeout: 30000 });
  const combinar = dlg.getByLabel(/Combinar todos os PDFs/i);
  if (!(await combinar.isChecked().catch(() => false))) await combinar.check({ force: true }).catch(async () => { await dlg.getByText(/Combinar todos os PDFs/i).click(); });
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 180000 }), dlg.getByRole("button", { name: /^Baixar$/ }).click()]);
  const caminho = await dl.path();
  if (!caminho) throw new Error("download falhou");
  const buf = new Uint8Array(fs.readFileSync(caminho));
  await dl.delete().catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});
  return buf;
}

const fila: Promise<void>[] = [];
async function processar(page: Page, l: Linha, numeros: Set<string>) {
  let buf: Uint8Array;
  try {
    buf = await baixar(page, l);
  } catch (err) {
    resumo.erros.push(`${l.nome}: ${(err as Error).message.split("\n")[0]}`);
    log(`✖ ${l.nome}: ${(err as Error).message.split("\n")[0]}`);
    await print(page, `env-${l.id.slice(0, 8)}`);
    await page.keyboard.press("Escape").catch(() => {});
    return;
  }
  // leitura + Drive + base em segundo plano, enquanto o navegador já baixa o próximo
  while (fila.length >= PARALELO) await Promise.race(fila);
  const t = gravar(l, buf, numeros).finally(() => fila.splice(fila.indexOf(t), 1));
  fila.push(t);
}

async function gravar(l: Linha, buf: Uint8Array, numeros: Set<string>) {
  let lidas: Proposta[];
  try { lidas = await ler(buf.slice()); } catch (err) {
    resumo.erros.push(`${l.nome}: ${(err as Error).message.split("\n")[0]}`);
    return;
  }
  // envelope com mais de uma proposta: cada uma vira um registro (o envelope fica com a primeira)
  for (const [k, p] of lidas.entries()) await gravarUma(l, buf, numeros, p, k === 0 ? l.id : null);
}

async function gravarUma(l: Linha, buf: Uint8Array, numeros: Set<string>, p: Proposta, envelope: string | null) {
  try {
    if (!p.numero_proposta || /empresa não encontrada/i.test(p.avisos.join(" "))) {
      resumo.ignorados++;
      fs.writeFileSync(`erros/nao-pim-${l.id.slice(0, 8)}.pdf`, buf);
      await site("/api/ingest", { docusignVistos: [{ envelope_id: l.id, situacao: "nao_e_pim", assunto: l.nome }] });
      log(`ignorado (não parece proposta PIM): ${l.nome}`);
      return;
    }
    if (PRACA_OUTRA_CORRETORA.includes(p.praca_codigo)) {
      resumo.ignorados++;
      await site("/api/ingest", { docusignVistos: [{ envelope_id: l.id, situacao: "outra_corretora", numero_proposta: p.numero_proposta, assunto: l.nome }] });
      log(`ignorado (praça ${p.praca_codigo}, outra corretora): ${l.nome}`);
      return;
    }
    if (numeros.has(p.numero_proposta)) {
      resumo.repetidos++;
      await site("/api/ingest", { docusignVistos: [{ envelope_id: l.id, situacao: "ja_na_base", numero_proposta: p.numero_proposta, assunto: l.nome }] });
      log(`${p.numero_proposta} já está na base — não duplicado`);
      return;
    }
    if (p.avisos.length) {
      resumo.avisos.push(`${p.numero_proposta}: ${p.avisos.join("; ")}`);
      fs.writeFileSync(`erros/aviso-${p.numero_proposta}.pdf`, buf);
    }
    const nome = nomeArquivo(p);
    const up = await drive({ action: "upload", pasta: praca(p.praca_codigo).pasta, nome, numero: p.numero_proposta, base64: Buffer.from(buf).toString("base64") });
    const r = await site("/api/ingest", {
      propostas: [{ dados: p, origem: "docusign", envelope_id: envelope, status: "assinada", drive_file_id: up.id, drive_url: up.url, arquivo_nome: nome }],
      docusignVistos: [{ envelope_id: l.id, situacao: "gravada", numero_proposta: p.numero_proposta, assunto: l.nome }],
    });
    if (r.erros?.length) throw new Error(r.erros.join("; "));
    numeros.add(p.numero_proposta);
    resumo.salvos++;
    log(`✔ ${p.numero_proposta} · ${p.razao_social} · praça ${p.praca_codigo} · ${p.total_vidas} vidas`);
  } catch (err) {
    resumo.erros.push(`${l.nome}: ${(err as Error).message.split("\n")[0]}`);
    log(`✖ ${l.nome}: ${(err as Error).message.split("\n")[0]}`);
  }
}

// ------------------------------------------------------------------ principal
async function main() {
  if (!EMAIL || !SENHA) {
    console.log("DocuSign ainda não configurado (faltam os secrets DOCUSIGN_EMAIL / DOCUSIGN_SENHA). Nada a fazer.");
    return;
  }
  const salvo = (await site("/api/docusign/sessao")).state;
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1440, height: 900 }, storageState: salvo || undefined });
  const page = await ctx.newPage();
  try {
    await entrar(page);
    await site("/api/docusign/sessao", { state: await ctx.storageState() });

    const ja = (await site(`/api/existing?docusign=1${REVER ? "&rever=1" : ""}`)) as { numeros: string[]; envelopes: string[] };
    const numeros = new Set(ja.numeros);
    const vistos = new Set(ja.envelopes.map((x) => x.toLowerCase()));
    if (TUDO) {
      // carga histórica: tira o filtro de data ("Últimos 6 meses")
      const limpar = page.locator('[data-qa="date-filter-tag-dateFilter-dismiss"]');
      if (await limpar.isVisible().catch(() => false)) { await limpar.click(); await page.waitForTimeout(4000); }
    }
    const limite = new Date(Date.now() - DIAS * 86400e3);
    const feitos = new Set<string>();
    let fim = false;
    // página por página: lê a lista, baixa os novos dessa página e só então avança
    for (let pg = 1; pg < 1000 && !fim; pg++) {
      const ls = (await linhas(page)).filter((l) => !feitos.has(l.id));
      // página já vista (ex.: depois de recarregar a lista voltou ao início): só avança
      ls.forEach((l) => feitos.add(l.id));
      const minha = !TUDO || PARTES === 1 || (pg - 1) % PARTES === PARTE;
      const daJanela = !minha ? [] : TUDO ? ls : ls.filter((l) => { const d = dataBr(l.data); return !d || d >= limite; });
      resumo.listados += daJanela.length;
      if (!TUDO && daJanela.length < ls.length) fim = true;
      for (const l of daJanela.filter((x) => !vistos.has(x.id.toLowerCase()))) {
        if (resumo.novos >= LIMITE) { fim = true; break; }
        resumo.novos++;
        await processar(page, l, numeros);
      }
      if (fim) break;
      const prox = page.getByRole("button", { name: /próxima página|next page/i }).first();
      if (!(await prox.isEnabled().catch(() => false))) break;
      await prox.click();
      await page.waitForTimeout(3500);
      if (pg % 10 === 0) { log(`página ${pg} · ${resumo.listados} vistos · ${resumo.salvos} gravados`); await site("/api/docusign/sessao", { state: await ctx.storageState() }).catch(() => {}); }
    }
    await Promise.all(fila);
    log(`${resumo.listados} envelopes concluídos ${TUDO ? "(todos)" : `nos últimos ${DIAS} dias`} · ${resumo.novos} novos lidos`);
    await site("/api/docusign/sessao", { state: await ctx.storageState() }).catch(() => {});
  } catch (e) {
    await print(page, "falha");
    throw e;
  } finally {
    await browser.close();
  }
}

main()
  .catch((e) => { resumo.erros.push((e as Error).message); console.error(e); process.exitCode = 1; })
  .finally(async () => {
    console.log(JSON.stringify(resumo, null, 1));
    if (SITE && TOKEN && EMAIL) await site("/api/ingest", { execucaoDocusign: { ...resumo, erros: resumo.erros.length } }).catch(() => {});
    const f = process.env.GITHUB_STEP_SUMMARY;
    if (f) fs.appendFileSync(f, `### Robô DocuSign\n- listados: ${resumo.listados} · novos: ${resumo.novos} · gravados: **${resumo.salvos}** · já na base: ${resumo.repetidos} · não PIM: ${resumo.ignorados}\n${resumo.erros.map((x) => `- ❌ ${x}`).join("\n")}\n`);
  });
