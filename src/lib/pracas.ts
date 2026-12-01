// Código da praça (filial) → nome e pasta no Drive (BITIX CONTRATOS/<pasta>)
export const PRACAS: Record<string, { nome: string; curto: string; pasta: string }> = {
  "0241": { nome: "SP CAPITAL", curto: "SP Capital", pasta: "SÃO PAULO CAPITAL" },
  "194A": { nome: "RIBEIRÃO PRETO", curto: "Ribeirão Preto", pasta: "SÃO PAULO INTERIOR" },
  "1A58": { nome: "MINAS GERAIS", curto: "Minas Gerais", pasta: "MINAS GERAIS" },
  "1A5A": { nome: "NDI MINAS GERAIS", curto: "NDI Minas", pasta: "MINAS GERAIS" },
  "47AA": { nome: "MANAUS", curto: "Manaus", pasta: "MANAUS" },
  "49A8": { nome: "GOIÂNIA", curto: "Goiânia", pasta: "GOIANIA" },
  "276": { nome: "NATAL", curto: "Natal", pasta: "NATAL" },
  "2762": { nome: "BELÉM", curto: "Belém", pasta: "BELEM" },
  "2764": { nome: "PARAUAPEBAS", curto: "Parauapebas", pasta: "PARAUAPEBAS" },
  "2765": { nome: "SÃO LUÍS", curto: "São Luís", pasta: "SÃO LUIS" },
  "2766": { nome: "TERESINA", curto: "Teresina", pasta: "TERESINA" },
  "2767": { nome: "JOÃO PESSOA", curto: "João Pessoa", pasta: "JOAO PESSOA" },
  "2769": { nome: "MOSSORÓ", curto: "Mossoró", pasta: "MOSSORO" },
  "2771": { nome: "CAMPINA GRANDE", curto: "Campina Grande", pasta: "CAMPINA GRANDE" },
  "156": { nome: "MATRIZ", curto: "Matriz", pasta: "FORTALEZA" },
  "9876": { nome: "VH AMELS", curto: "VH Amels", pasta: "FORTALEZA" },
  "735": { nome: "CONCEITO", curto: "Conceito", pasta: "FORTALEZA" },
  "9050": { nome: "VH CONCEITO", curto: "VH Conceito", pasta: "FORTALEZA" },
  "1061": { nome: "JUAZEIRO", curto: "Juazeiro", pasta: "JUAZEIRO" },
  "7452": { nome: "RECIFE", curto: "Recife", pasta: "RECIFE" },
  "9172": { nome: "PLENITUDE", curto: "Plenitude", pasta: "PLENITUDE" },
};

export function praca(codigo?: string | null) {
  if (!codigo) return { nome: "SEM PRAÇA", curto: "—", pasta: "OUTRAS" };
  const c = codigo.trim().toUpperCase();
  return PRACAS[c] || PRACAS[c.padStart(4, "0")] || { nome: `PRAÇA ${c}`, curto: "", pasta: "OUTRAS" };
}
