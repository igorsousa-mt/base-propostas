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

  const cab = (await page.locator("table thead th").allInnerTexts()).map((c) => c.trim());
  const col = (re: RegExp) => cab.findIndex((c) => re.test(c));
  const iOrc = col(/^Or[çc]amento/i), iBen = col(/^Benefici/i), iTit = col(/Titular/i), iDep = col(/Dependentes/i), iEditar = col(/Editar/i), iCancelar = col(/Cancelar/i);
  if (iEditar < 0 || iEditar === iCancelar) throw new Error("coluna Editar não identificada com segurança");
  // escolhe: 1 com responsável financeiro (beneficiário ≠ titular) e 1 com dependentes
  const linhas = await page.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => (td as HTMLElement).innerText.trim())));
  const nRF = process.env.ORC || linhas.find((l) => /RESPONS/i.test(l[iTit]) && Number(l[iDep]) > 1)?.[iOrc];
  const nDep = undefined as string | undefined;
  console.log("escolhidos:", JSON.stringify({ responsavel: nRF, dependentes: nDep, linhas: linhas.length }));
  for (const [nome, num] of [["resp-financeiro", nRF], ["com-dependentes", nDep]] as const) {
    if (!num) continue;
    await page.goto("https://www.hapvida.com.br/corretor/pages/cadastro/busca_orcamento.faces", { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    if (proc) await page.locator('[id="formulario_busca:status"]').selectOption({ label: proc });
    await page.locator('[id="formulario_busca:dataInicio"]').fill(dd(new Date(hoje.getFullYear(), hoje.getMonth() - 2, 1)));
    await page.locator('[id="formulario_busca:dataFim"]').fill(dd(hoje));
    await page.locator('[id="formulario_busca:numeroMatricula"]').fill(String(num).replace(/\D/g, ""));
    await page.locator('input[type="submit"][value*="Pesquisar"]').first().click();
    await page.waitForLoadState("networkidle").catch(() => {});
    const linha = page.locator("tbody tr", { hasText: String(num) }).first();
    await linha.locator("td").nth(iEditar).locator("button, a").first().click();
    await page.waitForURL(/digitar_orcamento/, { timeout: 60000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    await registrar(page, nome);
  }
} catch (e) {
  console.log("ERRO:", (e as Error).message);
  await registrar(page, "erro");
} finally {
  await browser.close();
}
