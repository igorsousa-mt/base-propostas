/**
 * Diagnóstico (uma vez): registra o FORMATO das chamadas de API que o portal faz no login e na lista de Enviadas,
 * para montarmos a checagem leve sem navegador. Nunca imprime valores de senha, usuário ou sessão.
 */
import { chromium } from "playwright";

const linha = process.env.PLANIUM_ACCOUNTS!.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((t) => t.length >= 4 && t[0] === (process.env.FILIAL || "0241"))!;
const login = linha[linha.length - 2], senha = linha[linha.length - 1];
const SEGUROS = new Set(["action", "acao", "tipo", "method", "view", "filtro", "type", "modulo", "page", "pagina", "limit", "ipp", "status", "origem", "app", "tipo_login"]);

function forma(v: unknown, depth = 0): unknown {
  if (v === null || v === undefined) return v;
  if (Array.isArray(v)) return depth > 2 ? `array(${v.length})` : [`array(${v.length})`, v.length ? forma(v[0], depth + 1) : null];
  if (typeof v === "object") {
    if (depth > 2) return "obj";
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).slice(0, 40).map(([k, x]) => [k, SEGUROS.has(k.toLowerCase()) && typeof x !== "object" ? x : forma(x, depth + 1)]));
  }
  return typeof v === "string" ? `str(${(v as string).length})` : typeof v;
}

const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
page.on("requestfinished", async (req) => {
  const u = new URL(req.url());
  if (!/\.api|\.php|\/svc\//.test(u.pathname) || req.method() === "OPTIONS") return;
  let body: unknown = req.postData();
  try { body = JSON.parse(String(body)); } catch { /* form */ }
  if (typeof body === "string") body = Object.fromEntries([...new URLSearchParams(body)].map(([k, v]) => [k, SEGUROS.has(k.toLowerCase()) ? v : `str(${v.length})`]));
  const res = await req.response();
  let rb: unknown = null;
  try { rb = await res?.json(); } catch { rb = `nao-json (${(await res?.text().catch(() => ""))?.length})`; }
  const hdr = Object.keys(await req.allHeaders()).filter((h) => !/^(sec-|accept|user-agent|referer|origin|content-length|connection|host)/i.test(h));
  if (/login\.api/.test(u.pathname)) {
    const r = (rb as { result?: Record<string, unknown> }) || {};
    console.log("LOGIN result keys:", JSON.stringify(Object.keys(r.result || {})), "top keys:", JSON.stringify(Object.keys(rb as object || {})), "resp headers:", JSON.stringify(Object.keys((await res?.allHeaders()) || {})));
    const sess = await page.evaluate(() => sessionStorage.bitix_session || "").catch(() => "");
    console.log("token aparece em result? ", Object.entries(r.result || {}).filter(([, v]) => typeof v === "string" && (v as string).length > 100).map(([k, v]) => `${k}:${(v as string).length}`), "sess len agora:", sess.length);
  }
  console.log(JSON.stringify({ quando: page.url().replace(/[?#].*/, ""), metodo: req.method(), url: `${u.host}${u.pathname}`, query: [...u.searchParams.keys()], headers: hdr, corpo: forma(body), status: res?.status(), resposta: forma(rb) }));
});
await page.goto("https://gndi.planium.io/web/login/?tipo=admin");
const user = page.locator('input#userid, input[name="userid"]').first();
await user.waitFor();
await user.fill(login);
await page.locator('input[type="password"]').first().fill(senha);
await page.locator('input[type="password"]').first().press("Enter");
const vendas = page.getByText("Ver as Vendas");
await vendas.waitFor({ timeout: 45000 }).catch(() => {});
if (await vendas.isVisible().catch(() => false)) await vendas.click();
await page.waitForURL(/portalvenda/, { timeout: 45000 });
await page.waitForTimeout(8000);
console.log("---- abrindo Enviadas");
await page.evaluate(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const inj = (window as any).angular.element(document.body).injector();
  inj.get("$location").path("/portalvenda/finalizadas");
  inj.get("$rootScope").$applyAsync();
});
await page.waitForTimeout(25000);
const cand = await page.evaluate(() => { const s = sessionStorage.bitix_session; const ld = JSON.parse(sessionStorage.login_data || "{}"); return { igualAlgumCampo: Object.entries(ld).filter(([, v]) => v === s).map(([k]) => k), pareceJWT: /^ey/.test(s), pontos: s.split(".").length }; });
console.log("sessao:", JSON.stringify(cand));
const ss = await page.evaluate(() => Object.fromEntries(Object.keys(sessionStorage).map((k) => [k, sessionStorage[k].length])));
console.log("sessionStorage (tamanhos):", JSON.stringify(ss));
await browser.close();
