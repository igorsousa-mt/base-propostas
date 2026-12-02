/**
 * Robô dos planos individuais (Portal do Corretor Hapvida).
 * Para cada praça: entra no portal, lista os orçamentos PROCESSADO dos últimos meses, abre o "Editar" dos que
 * ainda não estão na base e lê o Resumo (já vem na página). Só LÊ: nunca clica em salvar, avançar ou cancelar.
 *
 * Secrets: HAPVIDA_PRACAS (codigo;senha por linha — o mesmo do robô de orçamentos), SITE_URL, INGEST_TOKEN.
 * Opcionais: DIAS (janela diária, padrão 15) ou MESES (carga histórica, só quando informado), LIMITE (máx. de orçamentos abertos por execução), PRACAS (ex.: "0241,194A").
 */
import { chromium, type Page } from "playwright";
import fs from "node:fs";
import { parseResumo, type Individual } from "../src/lib/individual";

const SITE = String(process.env.SITE_URL || "").replace(/\/$/, "");
const TOKEN = String(process.env.INGEST_TOKEN || "");
const MESES = Number(process.env.MESES || 0);
const DIAS = Number(process.env.DIAS || 15);
const LIMITE = Number(process.env.LIMITE || 0) || Infinity;
const SO = String(process.env.PRACAS || "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
const BASE = "https://www.hapvida.com.br/corretor";
const BUSCA = `${BASE}/pages/cadastro/busca_orcamento.faces`;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

const pracas = String(process.env.HAPVIDA_PRACAS || "")
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [codigo = "", senha = ""] = l.split(";").map((x) => x.trim()); return { codigo: codigo.toUpperCase(), senha }; })
  .filter((p) => p.codigo && p.senha && (!SO.length || SO.includes(p.codigo)));
if (!pracas.length || !SITE || !TOKEN) throw new Error("HAPVIDA_PRACAS, SITE_URL e INGEST_TOKEN são obrigatórios");

const dd = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const INICIO = dd(MESES > 0 ? new Date(hoje.getFullYear(), hoje.getMonth() - (MESES - 1), 1) : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - DIAS));
const FIM = dd(hoje);

async function site(path: string, body?: unknown) {
  const r = await fetch(SITE + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

type Linha = { orcamento: string; vendedor: string; tipo: string; statusData: string; envio: string; dependentes: string; vencimento: string; vigencia: string };

async function entrar(page: Page, codigo: string, senha: string) {
  await page.goto(`${BASE}/login.faces`, { waitUntil: "domcontentloaded" });
  await page.locator('[id="login_form:username"]').fill(codigo);
  await page.locator('[id="login_form:password"]').fill(senha);
  await page.locator('[id="login_form:password"]').press("Enter");
  await page.waitForLoadState("networkidle").catch(() => {});
  if (await page.locator('[id="login_form:password"]').count()) throw new Error("login recusado (confira a senha da praça)");
}

async function pesquisar(page: Page, numero = "") {
  await page.goto(`${BASE}/pages/home.faces`, { waitUntil: "domcontentloaded" }).catch(() => {});
  await page.goto(BUSCA, { waitUntil: "networkidle" });
  if (/Internal Server Error/i.test(await page.title().catch(() => ""))) throw new Error("portal: erro interno");
  await page.waitForTimeout(1200);
  const st = page.locator('[id="formulario_busca:status"]');
  const proc = (await st.locator("option").allInnerTexts()).find((o) => /^PROCESSADO$/i.test(o.trim()));
  if (!proc) throw new Error("status PROCESSADO não existe no filtro");
  await st.selectOption({ label: proc });
  await page.locator('[id="formulario_busca:dataInicio"]').fill(INICIO);
  await page.locator('[id="formulario_busca:dataFim"]').fill(FIM);
  await page.locator('[id="formulario_busca:numeroMatricula"]').fill(numero);
  await page.locator('input[type="submit"][value*="Pesquisar"]').first().click();
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(800);
}

async function colunas(page: Page) {
  const cab = (await page.locator("table thead th").allInnerTexts()).map((c) => c.trim());
  const col = (re: RegExp) => cab.findIndex((c) => re.test(c));
  const ix = {
    orc: col(/^Or[çc]amento/i), vend: col(/^Vendedor/i), tit: col(/Titular/i), st: col(/^Status/i), envio: col(/Envio/i),
    dep: col(/^Dependentes/i), venc: col(/^Vencimento/i), vig: col(/^Vig[êe]ncia/i), editar: col(/Editar/i), cancelar: col(/Cancelar/i),
  };
  if (ix.orc < 0 || ix.editar < 0 || ix.editar === ix.cancelar) throw new Error(`colunas inesperadas: ${cab.join(" | ")}`);
  return ix;
}

async function listar(page: Page): Promise<Linha[]> {
  await pesquisar(page);
  const ix = await colunas(page);
  // mostra o máximo de linhas por página que o portal permitir
  const rpp = page.locator('select[id$="_rppDD"]').first();
  if (await rpp.count()) {
    const ops = (await rpp.locator("option").allInnerTexts()).map(Number).filter(Boolean);
    if (ops.length) { await rpp.selectOption(String(Math.max(...ops))); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500); }
  }
  const out = new Map<string, Linha>();
  for (let pag = 0; pag < 400; pag++) {
    const rows = await page.locator("tbody tr[data-ri]").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => (td as HTMLElement).innerText.trim())));
    for (const r of rows) {
      const orc = (r[ix.orc] || "").replace(/\D/g, "");
      if (!orc) continue;
      out.set(orc, { orcamento: orc, vendedor: r[ix.vend] || "", tipo: r[ix.tit] || "", statusData: r[ix.st] || "", envio: r[ix.envio] || "", dependentes: r[ix.dep] || "", vencimento: ix.venc >= 0 ? r[ix.venc] : "", vigencia: ix.vig >= 0 ? r[ix.vig] : "" });
    }
    const prox = page.locator(".ui-paginator-next").first();
    if (!(await prox.count()) || /ui-state-disabled/.test((await prox.getAttribute("class")) || "")) break;
    const antes = rows[0]?.[ix.orc];
    await prox.click();
    await page.waitForFunction((a) => document.querySelector("tbody tr[data-ri] td")?.textContent?.trim() !== a, antes, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  return [...out.values()];
}

async function abrir(page: Page, numero: string): Promise<string> {
  await pesquisar(page, numero);
  const ix = await colunas(page);
  const linha = page.locator("tbody tr[data-ri]", { hasText: numero }).first();
  if (!(await linha.count())) throw new Error("orçamento não encontrado na busca");
  // botão da coluna "Editar / Visualizar" — NUNCA o da coluna "Cancelar"
  await linha.locator("td").nth(ix.editar).locator("button, a").first().click();
  await page.waitForURL(/digitar_orcamento/, { timeout: 60000 });
  await page.waitForSelector('[id="step5"]', { state: "attached", timeout: 60000 });
  return page.content();
}

const resumo = { pracas: [] as string[], novos: 0, salvos: 0, erros: [] as string[], avisos: [] as string[] };
const existentes = new Set<string>((await site("/api/individual/existentes")).map((e: { orcamento: string }) => e.orcamento));
log(`${existentes.size} orçamentos já na base · período ${INICIO} a ${FIM} · ${pracas.length} praças`);
let restantes = LIMITE;
const browser = await chromium.launch();
try {
  const fila = [...pracas];
  const CONC = Number(process.env.CONCORRENCIA || 4); // praças em paralelo (cada uma com o seu login)
  await Promise.all(Array.from({ length: Math.min(CONC, fila.length) }, async () => {
  while (fila.length) {
    const p = fila.shift()!;
    const ctx = await browser.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", viewport: { width: 1400, height: 900 } });
    const page = await ctx.newPage();
    const lote: unknown[] = [];
    const enviar = async (force = false) => {
      if (lote.length && (force || lote.length >= 10)) {
        const r = await site("/api/individual/ingest", { itens: lote.splice(0) });
        resumo.salvos += r.salvos;
        resumo.erros.push(...r.erros);
      }
    };
    try {
      await entrar(page, p.codigo, p.senha);
      const lista = await listar(page);
      const novos = lista.filter((l) => !existentes.has(l.orcamento)).slice(0, Math.max(0, restantes));
      restantes -= novos.length;
      novos.forEach((l) => existentes.add(l.orcamento)); // reserva: outra praça não pega o mesmo
      log(`[${p.codigo}] ${lista.length} PROCESSADO no período · ${novos.length} novos`);
      resumo.pracas.push(`${p.codigo}: ${lista.length} processados, ${novos.length} novos`);
      for (const l of novos) {
        let html = "";
        for (let t = 1; t <= 3 && !html; t++) {
          try {
            html = await abrir(page, l.orcamento);
          } catch (e) {
            if (t === 3) { resumo.erros.push(`[${p.codigo}] ${l.orcamento}: ${(e as Error).message}`); break; }
            await page.waitForTimeout(3000 * t);
            await entrar(page, p.codigo, p.senha).catch(() => {});
          }
        }
        if (!html) continue;
        try {
          const d: Individual = parseResumo(html);
          d.orcamento ||= l.orcamento;
          if (d.avisos.length) resumo.avisos.push(`${l.orcamento}: ${d.avisos.join("; ")}`);
          const mv = l.vendedor.match(/^(\d+)\s*-?\s*(.*)$/);
          const ms = l.statusData.match(/^(.*?)\s*(\d{2}\/\d{2}\/\d{4})?$/);
          lote.push({
            dados: d, praca_codigo: p.codigo, vendedor_codigo: mv?.[1] || "", vendedor_nome: (mv?.[2] || l.vendedor).trim(),
            status: (ms?.[1] || l.statusData).trim(), data_status: ms?.[2] || null, data_envio: l.envio, vencimento: l.vencimento, vigencia: l.vigencia,
          });
          resumo.novos++;
          existentes.add(l.orcamento);
          await enviar();
        } catch (e) {
          resumo.erros.push(`[${p.codigo}] ${l.orcamento}: leitura — ${(e as Error).message}`);
        }
      }
      await enviar(true);
    } catch (e) {
      resumo.erros.push(`[${p.codigo}] ${(e as Error).message}`);
      log(`[${p.codigo}] ERRO`, (e as Error).message);
      await page.screenshot({ path: `erro-ind-${p.codigo}.png` }).catch(() => {});
      await enviar(true).catch(() => {});
    } finally {
      await ctx.close();
    }
  }
  }));
} finally {
  await browser.close();
}
await site("/api/individual/ingest", { execucao: { pracas: pracas.length, ok: resumo.pracas.length, salvos: resumo.salvos, erros: resumo.erros.length } }).catch(() => {});
const md = [
  `## Planos individuais — ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
  `- Período: ${INICIO} a ${FIM} · praças OK: **${resumo.pracas.length}/${pracas.length}** · novos lidos: **${resumo.novos}** · salvos: **${resumo.salvos}**`,
  "", "### Por praça", ...resumo.pracas.map((s) => `- ${s}`),
  "", `### Erros (${resumo.erros.length})`, ...resumo.erros.slice(0, 80).map((s) => `- ${s}`),
  "", `### Avisos (${resumo.avisos.length})`, ...resumo.avisos.slice(0, 80).map((s) => `- ${s}`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
if (!resumo.pracas.length) process.exit(1);
