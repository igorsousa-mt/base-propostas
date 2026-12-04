/** Relê do Drive os PDFs das propostas que vieram do DocuSign e regrava na base com o leitor atual. */
import { getDocumentProxy } from "unpdf";
import { extractPages, parsePropostas, PRACA_OUTRA_CORRETORA } from "../src/lib/parser";

const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const TOKEN = process.env.INGEST_TOKEN || "";
const DRIVE_URL = process.env.DRIVE_WEBAPP_URL || "";
const DRIVE_SECRET = process.env.DRIVE_SECRET || "";
const PARTES = Number(process.env.PARTES || 1), PARTE = Number(process.env.PARTE || 0);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function site(path: string, body?: unknown) {
  const r = await fetch(SITE + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}
async function baixar(id: string) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(DRIVE_URL, { method: "POST", body: JSON.stringify({ action: "get", id, secret: DRIVE_SECRET }), redirect: "follow" });
      const j = await r.json();
      if (!j.ok && !j.base64) throw new Error(j.error || "falha");
      return new Uint8Array(Buffer.from(j.base64, "base64"));
    } catch (e) { if (i === 2) throw e; await new Promise((s) => setTimeout(s, 3000)); }
  }
  throw new Error("drive");
}

const base = (await site("/api/existing")) as { numero_proposta: string; origem: string; drive_file_id: string; drive_url?: string; arquivo_nome?: string }[];
const numeros = new Set(base.map((r) => r.numero_proposta));
const todos = base
  .filter((r) => r.origem === "docusign" && r.drive_file_id)
  // divisão pelo próprio número (a lista do site não vem sempre na mesma ordem)
  .filter((r) => [...r.numero_proposta].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PARTES === PARTE);
log(`${todos.length} propostas DocuSign para reler`);
let ok = 0, erro = 0;
const fila = [...todos];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let r = fila.shift(); r; r = fila.shift()) {
    try {
      const pdf = await getDocumentProxy(await baixar(r.drive_file_id));
      const lidas = parsePropostas(await extractPages(pdf));
      await pdf.loadingTask.destroy().catch(() => {});
      let p = lidas.find((x) => x.numero_proposta === r.numero_proposta);
      // número lido errado na carga anterior (ex.: "83235O"): troca o registro pelo número certo
      if (!p && lidas.length === 1 && lidas[0].numero_proposta && !numeros.has(lidas[0].numero_proposta)) {
        p = lidas[0];
        await site("/api/ingest", { removerNumeros: [r.numero_proposta] });
        await site("/api/ingest", { propostas: [{ dados: p, origem: "docusign", status: "assinada", drive_file_id: r.drive_file_id, drive_url: r.drive_url || null, arquivo_nome: r.arquivo_nome || null }] });
        numeros.add(p.numero_proposta);
        log(`${r.numero_proposta} → ${p.numero_proposta} (número corrigido)`);
        ok++;
        continue;
      }
      if (!p) throw new Error(`número lido ${lidas.map((x) => x.numero_proposta).join("/")} ≠ ${r.numero_proposta}`);
      if (PRACA_OUTRA_CORRETORA.includes(p.praca_codigo)) { await site("/api/ingest", { removerNumeros: [p.numero_proposta] }); ok++; continue; }
      // demais propostas do mesmo envelope que ainda não estão na base
      const extras = lidas.filter((x) => x !== p && x.numero_proposta && !numeros.has(x.numero_proposta) && !PRACA_OUTRA_CORRETORA.includes(x.praca_codigo));
      extras.forEach((x) => numeros.add(x.numero_proposta));
      const j = await site("/api/ingest", { propostas: [
        { dados: p, origem: "docusign" },
        ...extras.map((x) => ({ dados: x, origem: "docusign", status: "assinada", drive_file_id: r.drive_file_id, drive_url: r.drive_url || `https://drive.google.com/file/d/${r.drive_file_id}/view`, arquivo_nome: r.arquivo_nome })),
      ] });
      if (j.erros?.length) throw new Error(j.erros.join("; "));
      if (extras.length) log(`+ ${extras.map((x) => x.numero_proposta).join(", ")} (mesmo envelope de ${r.numero_proposta})`);
      ok++;
    } catch (e) { erro++; log(`✖ ${r.numero_proposta}: ${(e as Error).message}`); }
  }
}));
log(`relidas: ${ok} · erros: ${erro}`);
