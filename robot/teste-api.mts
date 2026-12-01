import { contas, entrar, listarEnviadas, urlPdf, SessaoExpirada } from "../src/lib/planium";
for (const c of contas(process.env.PLANIUM_ACCOUNTS!)) {
  const t0 = Date.now();
  try {
    const s = await entrar(c);
    let lista;
    try { lista = await listarEnviadas(s); } catch (e) { console.log(c.filial, "lista direta falhou:", (e as Error).message, e instanceof SessaoExpirada); continue; }
    let pdf = "-";
    if (lista[0]) { const u = await urlPdf(s, lista[0].propostaID); const r = await fetch(u, { method: "HEAD" }); pdf = `${r.status} ${r.headers.get("content-length")}`; }
    console.log(c.filial, c.praca, "OK", lista.length, "propostas · pdf", pdf, `${Date.now() - t0}ms`);
  } catch (e) { console.log(c.filial, c.praca, "ERRO", (e as Error).message, `${Date.now() - t0}ms`); }
}
