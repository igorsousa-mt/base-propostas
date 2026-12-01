// Código da praça (filial) → nome e pasta no Drive (BITIX CONTRATOS/<pasta>)
export const PRACAS: Record<string, { nome: string; curto: string; pasta: string }> = {
  "156": { nome: "FORTALEZA", curto: "Fortaleza", pasta: "FORTALEZA" },
  "735": { nome: "FORTALEZA", curto: "Fortaleza", pasta: "FORTALEZA" },
  "9876": { nome: "FORTALEZA", curto: "Fortaleza", pasta: "FORTALEZA" },
  "9050": { nome: "FORTALEZA", curto: "Fortaleza", pasta: "FORTALEZA" },
  "1061": { nome: "JUAZEIRO", curto: "Juazeiro", pasta: "JUAZEIRO" },
  "9172": { nome: "PLENITUDE", curto: "Plenitude", pasta: "PLENITUDE" },
  "2762": { nome: "BELÉM", curto: "Belém", pasta: "BELEM" },
  "2765": { nome: "SÃO LUÍS", curto: "São Luís", pasta: "SÃO LUIS" },
  "7452": { nome: "RECIFE", curto: "Recife", pasta: "RECIFE" },
  "0241": { nome: "SÃO PAULO CAPITAL", curto: "SP Capital", pasta: "SÃO PAULO CAPITAL" },
  "194A": { nome: "SÃO PAULO INTERIOR", curto: "SP Interior", pasta: "SÃO PAULO INTERIOR" },
  "1A58": { nome: "BELO HORIZONTE HAP", curto: "BH HAP", pasta: "MINAS GERAIS" },
  "1A5A": { nome: "BELO HORIZONTE NDI", curto: "BH NDI", pasta: "MINAS GERAIS" },
  "49A8": { nome: "GOIÂNIA", curto: "Goiânia", pasta: "GOIANIA" },
};

export function praca(codigo?: string | null) {
  if (!codigo) return { nome: "SEM PRAÇA", curto: "—", pasta: "OUTRAS" };
  const c = codigo.trim().toUpperCase();
  return PRACAS[c] || PRACAS[c.padStart(4, "0")] || { nome: `PRAÇA ${c}`, curto: "", pasta: "OUTRAS" };
}
