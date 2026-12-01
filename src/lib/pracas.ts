// Código da praça (filial) → nome e pasta no Drive (BITIX CONTRATOS/<pasta>)
export const PRACAS: Record<string, { nome: string; pasta: string }> = {
  "156": { nome: "FORTALEZA", pasta: "FORTALEZA" },
  "735": { nome: "FORTALEZA", pasta: "FORTALEZA" },
  "9876": { nome: "FORTALEZA", pasta: "FORTALEZA" },
  "9050": { nome: "FORTALEZA", pasta: "FORTALEZA" },
  "1061": { nome: "JUAZEIRO", pasta: "JUAZEIRO" },
  "9172": { nome: "PLENITUDE", pasta: "PLENITUDE" },
  "2762": { nome: "BELÉM", pasta: "BELEM" },
  "2765": { nome: "SÃO LUÍS", pasta: "SÃO LUIS" },
  "7452": { nome: "RECIFE", pasta: "RECIFE" },
  "0241": { nome: "SÃO PAULO CAPITAL", pasta: "SÃO PAULO CAPITAL" },
  "194A": { nome: "SÃO PAULO INTERIOR", pasta: "SÃO PAULO INTERIOR" },
  "1A58": { nome: "BELO HORIZONTE HAP", pasta: "MINAS GERAIS" },
  "1A5A": { nome: "BELO HORIZONTE NDI", pasta: "MINAS GERAIS" },
  "49A8": { nome: "GOIÂNIA", pasta: "GOIANIA" },
};

export function praca(codigo?: string | null) {
  if (!codigo) return { nome: "SEM PRAÇA", pasta: "OUTRAS" };
  const c = codigo.trim().toUpperCase();
  return PRACAS[c] || PRACAS[c.padStart(4, "0")] || { nome: `PRAÇA ${c}`, pasta: "OUTRAS" };
}
