/**
 * Robô diário: entra em cada acesso do portal Planium (GNDI/Hapvida), lista as propostas
 * protocoladas, baixa os PDFs novos, lê os dados, salva no Drive (BITIX CONTRATOS) e na base.
 *
 * Variáveis (secrets do GitHub):
 *   PLANIUM_ACCOUNTS  conteúdo do txt: FILIAL  PRAÇA  LOGIN  SENHA (uma por linha)
 *   SITE_URL          https://<projeto>.vercel.app
 *   INGEST_TOKEN      mesmo valor configurado na Vercel
 *   DRIVE_WEBAPP_URL  URL do App da Web do Apps Script
 *   DRIVE_SECRET      mesmo valor da propriedade SECRET do Apps Script
 * Opcionais: MODO=diario|completo|drive  (completo = reprocessa tudo; drive = também importa PDFs que só estão no Drive)
 *            LIMITE=n (máx. de PDFs por execução)  CONCORRENCIA=n
 */
import { chromium, type Page as PwPage } from "playwright";
import { getDocumentProxy } from "unpdf";
import { extractPages, parseProposta, type Proposta } from "../src/lib/parser";
import { praca } from "../src/lib/pracas";
import fs from "node:fs";

const env = (k: string, req = true) => {
  const v = process.env[k]?.trim();
  if (!v && req) throw new Error(`Variável ${k} não definida`);
  return v || "";
};
const SITE = env("SITE_URL").replace(/\/$/, "");
const TOKEN = env("INGEST_TOKEN");
const DRIVE_URL = env("DRIVE_WEBAPP_URL");
const DRIVE_SECRET = env("DRIVE_SECRET");
const MODO = (process.env.MODO || "diario").toLowerCase();
const DEBUG = (process.env.DEBUG_PROP || "").split(",").map((x) => x.trim()).filter(Boolean);
const LIMITE = Number(process.env.LIMITE || 0) || Infinity;
const CONC = Number(process.env.CONCORRENCIA || 3);
const BASE = "https://gndi.planium.io";
const MEM_MAX = Number(process.env.MEM_MAX_MB || 4500) * 1024 * 1024;
const PAUSA = "Parou antes do fim para não estourar a memória — a próxima execução continua de onde parou.";
const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

type Conta = { filial: string; praca: string; login: string; senha: string };
type PortalProp = {
  propostaID: number; oper_propnum: string; status: string; date_sig: string | null; date_vigencia: string | null;
  contratante_nome: string; datacriacao: string; vendedor_nome: string;
};

const resumo = { contas: 0, listadas: 0, novas: 0, salvas: 0, uploadsDrive: 0, jaNoDrive: 0, status: 0, erros: [] as string[], avisos: [] as string[], porConta: [] as string[] };
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

function contas(): Conta[] {
  const out: Conta[] = [];
  const vistos = new Set<string>();
  for (const raw of env("PLANIUM_ACCOUNTS").split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t.length < 4 || /^FILIAL$/i.test(t[0])) continue;
    const c = { filial: t[0], praca: t.slice(1, -2).join(" "), login: t[t.length - 2], senha: t[t.length - 1] };
    if (vistos.has(c.login)) continue; // mesmo login serve várias filiais (ex.: BH HAP/NDI)
    vistos.add(c.login);
    out.push(c);
  }
  return out;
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

function nomeArquivo(p: Proposta, pp?: PortalProp) {
  const nome = (pp?.contratante_nome || p.razao_social || p.responsavel_nome || "SEM NOME").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  const ds = pp?.date_sig || p.data_proposta || new Date().toISOString();
  const dt = new Date(ds.slice(0, 10) + "T12:00:00");
  return `${p.numero_proposta} - ${nome} - ${MESES[dt.getMonth()]}_${dt.getFullYear()}.pdf`;
}

async function ler(buf: Uint8Array) {
  const pdf = await getDocumentProxy(buf);
  try {
    return parseProposta(await extractPages(pdf));
  } finally {
    await pdf.cleanup().catch(() => {});
    await pdf.loadingTask.destroy().catch(() => {}); // libera a memória do pdf.js
  }
}

// ------------------------------------------------------------------ portal
async function entrar(page: PwPage, c: Conta, tentativa = 1): Promise<void> {
  await page.goto(`${BASE}/web/login/?tipo=admin`, { waitUntil: "domcontentloaded" });
  const user = page.locator('input#userid, input[name="userid"]').first();
  const pass = page.locator('input[type="password"]').first();
  await user.waitFor({ state: "visible", timeout: 30000 });
  await user.fill(c.login);
  await pass.fill(c.senha);
  const botao = page.getByRole("button", { name: /Entrar/i }).first();
  if (await botao.isVisible().catch(() => false)) await botao.click();
  else await pass.press("Enter");
  const vendas = page.getByText("Ver as Vendas", { exact: false });
  await Promise.race([
    vendas.waitFor({ state: "visible", timeout: 60000 }),
    page.waitForURL(/portalvenda|admin\/dashboard/, { timeout: 60000 }),
    page.getByText(/senha incorret/i).waitFor({ state: "visible", timeout: 60000 }),
  ]).catch(() => {});
  if (await vendas.isVisible().catch(() => false)) {
    await vendas.click();
    await page.waitForURL(/portalvenda/, { timeout: 60000 });
  } else if (!/portalvenda/.test(page.url())) {
    if (/login/.test(page.url())) {
      const txt = await page.locator("body").innerText().catch(() => "");
      if (/senha incorret/i.test(txt)) throw new Error("login falhou: usuário ou senha incorretos (confira no PLANIUM_ACCOUNTS)");
      if (tentativa < 2) return entrar(page, c, tentativa + 1); // travou sem resposta: tenta de novo
      throw new Error("login falhou: o portal não respondeu ao Entrar");
    }
    await page.goto(`${BASE}/web/portalvenda/`, { waitUntil: "domcontentloaded" });
  }
}

async function listar(page: PwPage): Promise<PortalProp[]> {
  // garante o app de vendas carregado e troca para "Enviadas" pelo roteador do próprio app (sem recarregar a página)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.waitForFunction(() => !!(window as any).angular?.element(document.body).injector?.(), null, { timeout: 60000, polling: 500 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inj = (window as any).angular.element(document.body).injector();
    inj.get("$location").path("/portalvenda/finalizadas");
    inj.get("$rootScope").$applyAsync();
  });
  const ler = () =>
    page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = window as any;
      if (!/finalizadas/.test(location.pathname)) return { ok: false, n: -1 };
      const t = document.querySelector("table");
      const s = t && w.angular.element(t).scope();
      const carregando = [...document.querySelectorAll(".modal, .swal2-container, [role=dialog]")].some(
        (e) => (e as HTMLElement).offsetParent !== null && /Inicializando|Carregando/i.test((e as HTMLElement).innerText)
      );
      if (!s || !Array.isArray(s.propostasRaw) || carregando) return { ok: false, n: -2 };
      return { ok: true, n: s.propostasRaw.length, total: s.totalItems };
    });
  let ultimo = -99, iguais = 0;
  const fim = Date.now() + 240000;
  while (Date.now() < fim) {
    const r = await ler().catch(() => ({ ok: false, n: -3 }));
    if (r.ok && r.n === ultimo) iguais++;
    else iguais = 0;
    ultimo = r.ok ? r.n : -99;
    if (iguais >= 3) break; // estável por ~6s
    await page.waitForTimeout(2000);
  }
  if (iguais < 3) throw new Error(`lista de Enviadas não carregou (${page.url()})`);
  return page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = (window as any).angular.element(document.querySelector("table")).scope();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return s.propostasRaw.map((p: any) => ({
      propostaID: p.propostaID, oper_propnum: String(p.oper_propnum || ""), status: p.status, date_sig: p.date_sig,
      date_vigencia: p.date_vigencia, contratante_nome: p.contratante_nome, datacriacao: p.datacriacao, vendedor_nome: p.vendedor_nome,
    }));
  });
}

async function urlPdf(page: PwPage, id: number): Promise<string> {
  const r = await page.evaluate(async (id) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const svc = performance.getEntriesByType("resource").map((e) => e.name).find((n) => /\/svc\/(portalvenda|common)\//.test(n));
    const base = svc ? svc.replace(/\/svc\/.*/, "/svc") : "https://v25-svc.planium.io/prod2/svc";
    const $http = w.angular.element(document.body).injector().get("$http");
    try {
      const res = await $http.post(base + "/common/s3.api", { action: "gets3url", tipo: "proposta", propnum: id }, {
        headers: { "Planium-dnv-Session": sessionStorage.bitix_session || "", "planium-dnv-fqdn": location.host },
      });
      return res.data;
    } catch (e) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { retcode: (e as any)?.status, message: "erro http " + JSON.stringify((e as any)?.data || "").slice(0, 80) };
    }
  }, id);
  if (!r?.s3url) throw new Error(`sem URL do PDF (${r?.retcode} ${r?.message || ""})`);
  return r.s3url;
}

// ------------------------------------------------------------------ pool simples
async function pool<T>(itens: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, async () => {
    while (i < itens.length) await fn(itens[i++]);
  }));
}

async function main() {
  const lista = contas();
  log(`${lista.length} acessos · modo ${MODO}`);
  const existentes = new Map<string, { planium_id: number | null; status: string | null; no_drive: boolean; drive_file_id: string | null; numero_proposta: string }>();
  const porPlanium = new Map<string, { planium_id: number | null; status: string | null; no_drive: boolean; drive_file_id: string | null; numero_proposta: string }>();
  for (const e of await site("/api/existing")) {
    existentes.set(String(e.numero_proposta), e);
    if (e.planium_id) porPlanium.set(String(e.planium_id), e);
  }
  log(`${existentes.size} propostas já na base`);

  const noDrive = new Map<string, { id: string; url: string; nome: string; pasta: string }>();
  const dl = await drive({ action: "list" });
  const vazios = new Set<string>();
  for (const f of dl.files) {
    if (!f.tamanho) { vazios.add(f.id); continue; } // envio com falha: refazer
    const m = String(f.nome).match(/^(\d+)\s*-/);
    if (m && !noDrive.has(m[1])) noDrive.set(m[1], f);
  }
  log(`${dl.files.length} PDFs no Drive (${noDrive.size} com nº de proposta)`);

  const vistosPortal = new Set<string>();
  let restantes = LIMITE;
  const browser = await chromium.launch();
  try {
    for (const c of lista) {
      const ctx = await browser.newContext({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", acceptDownloads: false });
      const page = await ctx.newPage();
      const tag = `${c.filial} ${c.praca}`;
      try {
        await entrar(page, c);
        const props = await listar(page);
        resumo.contas++;
        resumo.listadas += props.length;
        props.forEach((p) => vistosPortal.add(p.oper_propnum));

        // atualizações de status das que já existem
        const achar = (p: PortalProp) => porPlanium.get(String(p.propostaID)) || existentes.get(p.oper_propnum);
        const st = props
          .filter((p) => achar(p))
          .map((p) => ({ numero_proposta: String(achar(p)!.numero_proposta ?? p.oper_propnum), planium_id: p.propostaID, status: p.status, data_vigencia: p.date_vigencia, praca_codigo: c.filial }));
        for (let i = 0; i < st.length; i += 200) resumo.status += (await site("/api/ingest", { status: st.slice(i, i + 200) })).atualizados;

        const novas = props.filter((p) => {
          const e = achar(p);
          return MODO === "completo" || !e || !e.no_drive || (e.drive_file_id && vazios.has(e.drive_file_id));
        });
        const fazer = DEBUG.length ? props.filter((p) => DEBUG.includes(p.oper_propnum)) : novas.slice(0, Math.max(0, restantes));
        restantes -= fazer.length;
        log(`[${tag}] ${props.length} no portal · ${novas.length} a processar`);
        resumo.porConta.push(`${tag}: ${props.length} no portal, ${fazer.length} processadas`);
        resumo.novas += fazer.length;

        const lote: unknown[] = [];
        const enviar = async (force = false) => {
          if (lote.length && (force || lote.length >= 10)) {
            const r = await site("/api/ingest", { propostas: lote.splice(0) });
            resumo.salvas += r.ids.length;
            resumo.erros.push(...r.erros);
          }
        };
        await pool(fazer, CONC, async (pp) => {
          if (process.memoryUsage().rss > MEM_MAX) {
            if (!resumo.avisos.includes(PAUSA)) resumo.avisos.push(PAUSA);
            return; // encerra limpo; a próxima execução continua de onde parou
          }
          try {
            let url: string;
            try {
              url = await urlPdf(page, pp.propostaID);
            } catch (e) {
              if (/-99|expir/i.test((e as Error).message)) { await entrar(page, c); url = await urlPdf(page, pp.propostaID); }
              else throw e;
            }
            const res = await fetch(url);
            if (!res.ok) throw new Error(`download HTTP ${res.status}`);
            const buf = new Uint8Array(await res.arrayBuffer());
            const p = await ler(buf.slice()); // cópia: o pdf.js consome o buffer
            if (DEBUG.length) {
              const pdf = await getDocumentProxy(buf.slice());
              const pgs = await extractPages(pdf);
              const rep = pgs.find((g) => g.items.some((i) => /Nome do vendedor/i.test(i.s)));
              const lbl = rep?.items.find((i) => /Dados do representante/i.test(i.s));
              console.log(`DEBUG ${pp.oper_propnum} pág ${rep?.n}:`, JSON.stringify(rep?.items.filter((i) => lbl && i.y <= lbl.y + 2 && i.y > lbl.y - 45).map((i) => [Math.round(i.x), Math.round(i.y), i.s])));
              console.log(`DEBUG ${pp.oper_propnum} leitura: praça=${p.praca_codigo} vendedor=${p.vendedor_codigo}`);
              await pdf.loadingTask.destroy();
              return;
            }
            // vale o nº impresso no PDF (é o que nomeia os arquivos no Drive); o do portal só se o PDF não tiver
            p.numero_proposta ||= pp.oper_propnum;
            // praça = filial do acesso (o PDF pode trazer o código de outra filial)
            if (p.praca_codigo && p.praca_codigo !== c.filial) (p as Proposta & { praca_codigo_pdf?: string }).praca_codigo_pdf = p.praca_codigo;
            p.praca_codigo = c.filial;
            if (p.avisos.length) resumo.avisos.push(`${p.numero_proposta}: ${p.avisos.join("; ")}`);
            let d = noDrive.get(p.numero_proposta) || noDrive.get(pp.oper_propnum);
            if (d) resumo.jaNoDrive++;
            else {
              const nome = nomeArquivo(p, pp);
              // pasta = praça impressa na proposta (se não reconhecida, usa a do acesso)
              const pasta = praca(p.praca_codigo).pasta !== "OUTRAS" ? praca(p.praca_codigo).pasta : praca(c.filial).pasta;
              const up = await drive({ action: "upload", pasta, nome, numero: p.numero_proposta, base64: Buffer.from(buf).toString("base64") });
              d = { id: up.id, url: up.url, nome, pasta };
              noDrive.set(p.numero_proposta, d);
              if (!up.existia) resumo.uploadsDrive++;
            }
            lote.push({
              dados: p, origem: "planium", planium_id: pp.propostaID, status: pp.status, data_vigencia: pp.date_vigencia,
              data_proposta: p.data_proposta || pp.date_sig, drive_file_id: d.id, drive_url: d.url, arquivo_nome: d.nome,
            });
            await enviar();
          } catch (e) {
            resumo.erros.push(`[${tag}] ${pp.oper_propnum}: ${(e as Error).message}`);
          }
        });
        await enviar(true);
      } catch (e) {
        resumo.erros.push(`[${tag}] ${(e as Error).message}`);
        log(`[${tag}] ERRO`, (e as Error).message);
        await page.screenshot({ path: `erro-${c.filial}.png` }).catch(() => {});
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }

  // PDFs que só existem no Drive (base antiga) → importar para a base
  if (MODO === "drive" || MODO === "completo") {
    const so = [...noDrive.entries()].filter(([n]) => !existentes.has(n) && !vistosPortal.has(n)).slice(0, Math.max(0, restantes));
    log(`${so.length} PDFs só no Drive para importar`);
    const lote: unknown[] = [];
    await pool(so, CONC, async ([num, f]) => {
      if (process.memoryUsage().rss > MEM_MAX) {
        if (!resumo.avisos.includes(PAUSA)) resumo.avisos.push(PAUSA);
        return;
      }
      try {
        const g = await drive({ action: "get", id: f.id });
        const p = await ler(new Uint8Array(Buffer.from(g.base64, "base64")).slice());
        p.numero_proposta ||= num;
        lote.push({ dados: p, origem: "drive", drive_file_id: f.id, drive_url: f.url, arquivo_nome: f.nome });
        if (lote.length >= 10) { const r = await site("/api/ingest", { propostas: lote.splice(0) }); resumo.salvas += r.ids.length; resumo.erros.push(...r.erros); }
      } catch (e) {
        resumo.erros.push(`[drive] ${f.nome}: ${(e as Error).message}`);
      }
    });
    if (lote.length) { const r = await site("/api/ingest", { propostas: lote }); resumo.salvas += r.ids.length; resumo.erros.push(...r.erros); }
  }

  const md = [
    `## Robô de propostas — ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
    `- Acessos OK: **${resumo.contas}/${lista.length}**`,
    `- Propostas no portal: **${resumo.listadas}** · processadas: **${resumo.novas}** · salvas na base: **${resumo.salvas}**`,
    `- PDFs enviados ao Drive: **${resumo.uploadsDrive}** · já estavam no Drive: **${resumo.jaNoDrive}** · status atualizados: **${resumo.status}**`,
    "", "### Por acesso", ...resumo.porConta.map((s) => `- ${s}`),
    "", `### Erros (${resumo.erros.length})`, ...resumo.erros.slice(0, 100).map((s) => `- ${s}`),
    "", `### Avisos de leitura (${resumo.avisos.length})`, ...resumo.avisos.slice(0, 100).map((s) => `- ${s}`),
  ].join("\n");
  console.log(md);
  await site("/api/ingest", { execucao: { contas: resumo.contas, total: lista.length, salvas: resumo.salvas, erros: resumo.erros.length } }).catch(() => {});
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  if (resumo.contas === 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
