/**
 * Diagnóstico (temporário): entra no Portal do Corretor Hapvida numa praça, abre a busca de orçamentos,
 * pega um orçamento PROCESSADO e registra as telas até o resumo (prints + HTML em artefato privado, 1 dia).
 * Não altera nada no portal. Senhas vêm do secret HAPVIDA_PRACAS (codigo;senha por linha).
 */
import { chromium, type Page } from "playwright";
import fs from "node:fs";

const linhas = String(process.env.HAPVIDA_PRACAS || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const alvo = (process.env.PRACA || "0241").toUpperCase();
const linha = linhas.find((l) => l.split(";")[0].trim().toUpperCase() === alvo) || linhas[0];
if (!linha) throw new Error("HAPVIDA_PRACAS vazio");
const [codigo, senha] = linha.split(";").map((x) => x.trim());
fs.mkdirSync("diag", { recursive: true });
let n = 0;
async function registrar(page: Page, nome: string) {
  n++;
  await page.screenshot({ path: `diag/${String(n).padStart(2, "0")}-${nome}.png`, fullPage: true }).catch(() => {});
  fs.writeFileSync(`diag/${String(n).padStart(2, "0")}-${nome}.html`, await page.content());
  console.log(`[${n}] ${nome}: ${page.url().replace(/[?;].*/, "")}`);
}
const dd = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

const browser = await chromium.launch();
const page = await (await browser.newContext({ locale: "pt-BR", viewport: { width: 1400, height: 900 } })).newPage();
try {
  await page.goto("https://www.hapvida.com.br/corretor/login.faces", { waitUntil: "domcontentloaded" });
  await page.locator('[id="login_form:username"]').fill(codigo);
  await page.locator('[id="login_form:password"]').fill(senha);
  await page.locator('[id="login_form:password"]').press("Enter");
  await page.waitForLoadState("networkidle").catch(() => {});
  await registrar(page, "apos-login");

  await page.goto("https://www.hapvida.com.br/corretor/pages/cadastro/busca_orcamento.faces", { waitUntil: "domcontentloaded" });
  const hoje = new Date();
  await page.locator('[id="formulario_busca:dataInicio"]').fill(dd(new Date(hoje.getFullYear(), hoje.getMonth() - 2, 1)));
  await page.locator('[id="formulario_busca:dataFim"]').fill(dd(hoje));
  const opcoes = await page.locator('[id="formulario_busca:status"] option').allInnerTexts().catch(() => []);
  console.log("status disponíveis:", JSON.stringify(opcoes));
  const proc = opcoes.find((o) => /PROCESSAD/i.test(o));
  if (proc) await page.locator('[id="formulario_busca:status"]').selectOption({ label: proc });
  await page.locator('input[type="submit"][value*="Pesquisar"]').first().click();
  await page.waitForLoadState("networkidle").catch(() => {});
  await registrar(page, "busca");

  // cabeçalho da tabela e ações da primeira linha PROCESSADO
  const cab = await page.locator("table thead th, table tr:first-child th").allInnerTexts().catch(() => []);
  console.log("colunas:", JSON.stringify(cab.map((c) => c.trim()).filter(Boolean)));
  const linhaProc = page.locator("tr", { hasText: /PROCESSAD/i }).first();
  console.log("linhas PROCESSADO na página:", await page.locator("tr", { hasText: /PROCESSAD/i }).count());
  const acoes = await linhaProc.locator("a, input[type=image], img, button").evaluateAll((els) =>
    els.map((e) => ({ tag: e.tagName, title: e.getAttribute("title"), alt: e.getAttribute("alt"), src: (e.getAttribute("src") || "").split("/").pop(), id: e.id, txt: (e as HTMLElement).innerText?.trim() }))
  );
  console.log("ações da linha:", JSON.stringify(acoes));

  // botão da coluna "Editar / Visualizar" (NUNCA o da coluna "Cancelar")
  const iEditar = cab.map((c) => c.trim()).filter(Boolean).findIndex((c) => /Editar/i.test(c));
  const iCancelar = cab.map((c) => c.trim()).filter(Boolean).findIndex((c) => /Cancelar/i.test(c));
  if (iEditar < 0 || iEditar === iCancelar) throw new Error("coluna Editar não identificada com segurança");
  const editar = linhaProc.locator("td").nth(iEditar).locator("button, a").first();
  console.log("célula editar:", iEditar, "célula cancelar:", iCancelar, "texto da célula:", await linhaProc.locator("td").nth(iEditar).innerText().catch(() => "?"));
  if (await editar.count()) {
    await editar.click();
    await page.waitForLoadState("networkidle").catch(() => {});
    await registrar(page, "editar");
    // não clica em "Próximo"/"Salvar": só lista as abas/links e abre a aba "Resumo" se existir
    const abas = await page.locator("a, li, span.rich-tab-header, td.rich-tab-header, input[type=submit], button").evaluateAll((els) =>
      [...new Set(els.map((e) => ((e as HTMLElement).innerText || (e as HTMLInputElement).value || "").trim()).filter((t) => t && t.length < 40))]
    );
    console.log("abas/botões na tela de editar:", JSON.stringify(abas));
    const resumo = page.locator("a, span, td, li").filter({ hasText: /^\s*Resumo/i }).first();
    if (await resumo.count()) {
      await resumo.click();
      await page.waitForLoadState("networkidle").catch(() => {});
      await registrar(page, "resumo");
    } else console.log("aba Resumo não encontrada na primeira tela");
  } else console.log("não achei o botão de editar na linha");
} catch (e) {
  console.log("ERRO:", (e as Error).message);
  await registrar(page, "erro");
} finally {
  await browser.close();
}
