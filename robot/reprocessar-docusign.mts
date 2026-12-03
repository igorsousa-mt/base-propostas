/** Relê do Drive os PDFs das propostas que vieram do DocuSign e regrava na base com o leitor atual. */
import { getDocumentProxy } from "unpdf";
import { extractPages, parseProposta, PRACA_OUTRA_CORRETORA } from "../src/lib/parser";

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

const todos = ((await site("/api/existing")) as { numero_proposta: string; origem: string; drive_file_id: string }[])
  .filter((r) => r.origem === "docusign" && r.drive_file_id)
  .filter((_, i) => i % PARTES === PARTE);
log(`${todos.length} propostas DocuSign para reler`);
let ok = 0, erro = 0;
const fila = [...todos];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let r = fila.shift(); r; r = fila.shift()) {
    try {
      const pdf = await getDocumentProxy(await baixar(r.drive_file_id));
      const p = parseProposta(await extractPages(pdf));
      await pdf.loadingTask.destroy().catch(() => {});
      if (p.numero_proposta !== r.numero_proposta) throw new Error(`número lido ${p.numero_proposta} ≠ ${r.numero_proposta}`);
      if (PRACA_OUTRA_CORRETORA.includes(p.praca_codigo)) { await site("/api/ingest", { removerNumeros: [p.numero_proposta] }); ok++; continue; }
      const j = await site("/api/ingest", { propostas: [{ dados: p, origem: "docusign" }] });
      if (j.erros?.length) throw new Error(j.erros.join("; "));
      ok++;
    } catch (e) { erro++; log(`✖ ${r.numero_proposta}: ${(e as Error).message}`); }
  }
}));
log(`relidas: ${ok} · erros: ${erro}`);
