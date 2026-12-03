import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

export type Coluna = { titulo: string; largura?: number; tipo?: "moeda" | "data" | "numero" | "link" };
export type Aba = { nome: string; colunas: Coluna[]; linhas: unknown[][] };

const NAVY = "FF0B0B5E";

// "2026-10-05" | "05/10/2026" -> Date (para o Excel filtrar/ordenar como data)
export const data = (v: unknown): Date | null => {
  if (!v) return null;
  const s = String(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return null;
};

export async function planilha(abas: Aba[], arquivo: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Base de Propostas";
  for (const a of abas) {
    const ws = wb.addWorksheet(a.nome, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = a.colunas.map((c) => ({
      header: c.titulo,
      width: c.largura ?? Math.max(12, c.titulo.length + 2),
      style: c.tipo === "moeda" ? { numFmt: '"R$" #,##0.00' } : c.tipo === "data" ? { numFmt: "dd/mm/yyyy" } : {},
    }));
    for (const l of a.linhas) {
      const row = ws.addRow(l.map((v, i) => (a.colunas[i].tipo === "link" && v ? { text: "abrir PDF", hyperlink: String(v) } : v ?? null)));
      a.colunas.forEach((c, i) => {
        if (c.tipo === "link" && l[i]) row.getCell(i + 1).font = { color: { argb: "FF1D4ED8" }, underline: true };
      });
    }
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    h.alignment = { vertical: "middle" };
    h.height = 20;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: a.colunas.length } };
  }
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${arquivo}"`,
      "cache-control": "no-store",
    },
  });
}

export const nomeArquivo = (base: string, de?: string | null, ate?: string | null) => {
  const f = (s: string) => s.split("-").reverse().join("-");
  const per = de || ate ? `_${de ? f(de) : "inicio"}_a_${ate ? f(ate) : "hoje"}` : "";
  return `${base}${per}.xlsx`;
};
