// Leitor das propostas (modelo Planium / Hapvida-NotreDame).
// Trabalha sobre itens de texto posicionados (x,y) extraídos do PDF, sem depender
// do número da página: cada seção é localizada pelo conteúdo.

export type Item = { s: string; x: number; y: number };
export type Page = { n: number; w: number; h: number; items: Item[] };

export type Plano = {
  tipo: "SAUDE" | "ODONTO";
  nome: string;
  reg_ans: string;
  segmentacao: string;
  coparticipacao: string;
  acomodacao: string;
  abrangencia: string;
  vidas: number | null;
  valor: number | null;
};

export type Beneficiario = {
  cpf: string;
  nome: string;
  nascimento: string; // dd/mm/aaaa
  estado_civil: string;
  nome_mae: string;
  registro_ans: string;
  valor: number | null;
  aproveitamento_carencia: string; // S / N
};

export type Assistencial = {
  tipo: string; // ODONTOLÓGICA, MÉDICA...
  nome: string;
  registro: string;
  abrangencia: string;
  segmentacao: string;
  acomodacao: string;
};

export type Proposta = {
  numero_proposta: string;
  data_proposta: string | null; // aaaa-mm-dd
  // empresa contratante
  cnpj: string;
  razao_social: string;
  nome_fantasia: string;
  ramo_atividade: string;
  inscricao_estadual: string;
  endereco: string;
  complemento: string;
  bairro: string;
  cep: string;
  cidade: string;
  uf: string;
  telefone_empresa: string;
  // responsável
  responsavel_nome: string;
  responsavel_cpf: string;
  responsavel_cargo: string;
  responsavel_telefone: string;
  responsavel_email: string;
  // produtos
  planos: Plano[];
  total_vidas: number | null;
  valor_total: number | null;
  // vendedor / praça
  vendedor_nome: string;
  vendedor_codigo: string;
  corretora_nome: string;
  praca_codigo: string;
  // beneficiários / assistenciais
  beneficiarios: Beneficiario[];
  assistenciais: Assistencial[];
  avisos: string[];
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const CPF_RE = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
const REG_ANS_BENEF_RE = /\d{3}\.\d{3}\/\d{2}-\d/;

export const num = (s: string | undefined | null): number | null => {
  if (!s) return null;
  const t = s.replace(/[^\d,.-]/g, "");
  if (!t) return null;
  const v = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(v) ? v : null;
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

function pageText(p: Page) {
  return p.items.map((i) => i.s).join(" ");
}

/** Agrupa itens em linhas (y parecidos), ordenadas de cima para baixo. */
function rows(items: Item[], tol = 3): Item[][] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: Item[][] = [];
  for (const it of sorted) {
    const r = out.find((row) => Math.abs(row[0].y - it.y) <= tol);
    if (r) r.push(it);
    else out.push([it]);
  }
  out.forEach((r) => r.sort((a, b) => a.x - b.x));
  return out;
}

/** Texto dentro de uma caixa (x0..x1, y0..y1). */
function box(p: Page, x0: number, x1: number, y0: number, y1: number) {
  return clean(
    p.items
      .filter((i) => i.x >= x0 && i.x < x1 && i.y >= y0 && i.y <= y1 && i.s.trim())
      .sort((a, b) => b.y - a.y || a.x - b.x)
      .map((i) => i.s)
      .join(" ")
  );
}

function find(p: Page, re: RegExp) {
  return p.items.find((i) => re.test(i.s));
}

// ---------------------------------------------------------------- página de dados
function parseDados(p: Page, out: Proposta) {
  const header = find(p, /^Nome do plano$/i);
  // Ancoragem vertical: no modelo padrão o cabeçalho "Nome do plano" fica em y≈413.
  const dy = header ? header.y - 413 : 0;
  const B = (x0: number, x1: number, yc: number, tol = 5) => box(p, x0, x1, yc + dy - tol, yc + dy + tol);

  out.numero_proposta ||= B(480, 640, 779, 8).replace(/\D/g, "");
  out.cnpj = B(60, 215, 720).replace(/\D/g, "");
  out.razao_social = B(250, 640, 719);
  out.nome_fantasia = B(60, 215, 706);
  out.ramo_atividade = B(250, 380, 706);
  out.inscricao_estadual = B(450, 640, 706);
  out.endereco = B(60, 245, 677);
  out.complemento = B(60, 245, 664);
  out.bairro = B(275, 440, 664);
  out.cep = B(470, 640, 663);
  out.cidade = B(60, 245, 650);
  out.uf = B(275, 330, 649);
  out.telefone_empresa = B(360, 440, 649);
  out.responsavel_nome = B(140, 640, 567);
  out.responsavel_cpf = B(60, 245, 552);
  out.responsavel_cargo = B(330, 640, 552);
  out.responsavel_telefone = B(60, 245, 537);
  out.responsavel_email = B(330, 640, 539);
  if (out.responsavel_email && !out.responsavel_email.includes("@")) out.responsavel_email = "";

  if (!header) {
    out.avisos.push("Tabela de produtos não encontrada");
    return;
  }
  // colunas pelo cabeçalho
  const headerRow = p.items.filter((i) => Math.abs(i.y - header.y) <= 3).sort((a, b) => a.x - b.x);
  const cols = headerRow.map((h) => ({ key: norm(h.s), x: h.x }));
  const colOf = (x: number) => {
    let c = cols[0];
    for (const k of cols) if (x >= k.x - 6) c = k;
    return c.key;
  };
  const odontoLabel = find(p, /^ODONTOLOGIA$/i);
  const totalItems = p.items.filter((i) => /^Total Final/i.test(i.s));

  const body = p.items.filter((i) => i.y < header.y - 3 && i.y > 20 && i.s.trim() && !/^Assinatura eletr/i.test(i.s) && !/^\d+\/\d+$/.test(i.s));
  for (const r of rows(body)) {
    const txt = r.map((i) => i.s).join(" ");
    if (/^(ODONTOLOGIA|SAÚDE|SAUDE|NOSSO PLANO)$/i.test(clean(txt))) continue;
    if (/Total Final/i.test(txt)) continue;
    const rec: Record<string, string> = {};
    for (const it of r) {
      const k = colOf(it.x);
      rec[k] = clean(((rec[k] || "") + " " + it.s));
    }
    const nome = rec["NOME DO PLANO"];
    if (!nome) continue;
    const tipo: Plano["tipo"] = odontoLabel && r[0].y < odontoLabel.y ? "ODONTO" : "SAUDE";
    out.planos.push({
      tipo,
      nome,
      reg_ans: (rec["REG. ANS"] || "").replace(/\s/g, ""),
      segmentacao: rec["SEG."] || "",
      coparticipacao: rec["COPART."] || "",
      acomodacao: rec["ACOMOD."] || "",
      abrangencia: rec["ABRANG."] || "",
      vidas: num(rec["VIDAS"]),
      valor: num(rec["TOT/ PLANO"] || rec["TOT/PLANO"]),
    });
  }
  // totais: soma das linhas "Total Final" (saúde + odonto)
  let vidas = 0, valor = 0, achou = false;
  for (const t of totalItems) {
    const row = p.items.filter((i) => Math.abs(i.y - t.y) <= 3 && i !== t).sort((a, b) => a.x - b.x);
    const vs = row.filter((i) => colOf(i.x) === "VIDAS").map((i) => num(i.s) ?? 0);
    const tt = row.filter((i) => colOf(i.x).startsWith("TOT")).map((i) => num(i.s) ?? 0);
    if (vs.length || tt.length) achou = true;
    const isOdonto = odontoLabel && t.y < odontoLabel.y;
    if (!isOdonto) vidas += vs.reduce((a, b) => a + b, 0);
    valor += tt.reduce((a, b) => a + b, 0);
  }
  if (achou) {
    out.total_vidas = vidas || out.planos.filter((p) => p.tipo === "SAUDE").reduce((a, b) => a + (b.vidas || 0), 0) || null;
    out.valor_total = Math.round(valor * 100) / 100;
  } else {
    out.total_vidas = out.planos.filter((p) => p.tipo === "SAUDE").reduce((a, b) => a + (b.vidas || 0), 0) || null;
    out.valor_total = Math.round(out.planos.reduce((a, b) => a + (b.valor || 0), 0) * 100) / 100 || null;
  }
}

// ---------------------------------------------------------------- representante
function parseRepresentante(p: Page, out: Proposta) {
  for (const r of rows(p.items)) {
    const t = r.map((i) => i.s);
    const joined = clean(t.join(" "));
    let m = joined.match(/Nome do vendedor:\s*(.*?)\s*C[óo]digo:\s*(\S+)/i);
    if (m) {
      out.vendedor_nome = clean(m[1]);
      out.vendedor_codigo = m[2];
    }
    m = joined.match(/Nome da representa[çc][ãa]o:\s*(.*?)\s*C[óo]digo:\s*(\S+)/i);
    if (m) {
      out.corretora_nome = clean(m[1]).replace(/\s*\(corretora\)\s*$/i, "");
      out.praca_codigo = m[2].replace(/R[úu]brica:?/i, "");
    }
  }
  // Fallback posicional: linha da representação fica logo abaixo da linha do vendedor.
  const vend = out.vendedor_nome ? p.items.find((i) => clean(i.s) === out.vendedor_nome) : undefined;
  const cod = out.vendedor_codigo ? p.items.find((i) => i.s.trim() === out.vendedor_codigo) : undefined;
  if (cod && !out.praca_codigo) {
    const pc = p.items.find((i) => Math.abs(i.x - cod.x) <= 25 && i.y < cod.y - 5 && i.y > cod.y - 25 && /^[0-9A-Z]{3,6}$/.test(i.s.trim()));
    if (pc) out.praca_codigo = pc.s.trim();
  }
  if (vend && !out.corretora_nome) {
    const cn = p.items.find((i) => Math.abs(i.x - vend.x) <= 25 && i.y < vend.y - 5 && i.y > vend.y - 25 && i.s.trim().length > 3);
    if (cn) out.corretora_nome = clean(cn.s).replace(/\s*\(corretora\)\s*$/i, "");
  }
  // data por extenso: "21 de outubro de 2026"
  const mes = p.items.find((i) => MESES.includes(i.s.trim().toLowerCase()));
  if (mes) {
    const near = p.items.filter((i) => Math.abs(i.y - mes.y) <= 10);
    const dia = near.filter((i) => /^\d{1,2}$/.test(i.s.trim()) && i.x < mes.x).sort((a, b) => b.x - a.x)[0];
    const ano = p.items.filter((i) => Math.abs(i.y - mes.y) <= 10 && /(20\d{2})/.test(i.s)).sort((a, b) => a.x - b.x).find((i) => i.x > mes.x);
    const y = ano?.s.match(/(20\d{2})/)?.[1];
    if (dia && y) {
      const mm = String(MESES.indexOf(mes.s.trim().toLowerCase()) + 1).padStart(2, "0");
      out.data_proposta = `${y}-${mm}-${dia.s.trim().padStart(2, "0")}`;
    }
  }
}

// ---------------------------------------------------------------- beneficiários
function parseBeneficiarios(p: Page, out: Proposta) {
  // Colunas pelo modelo paisagem (largura ≈ 884). Escala para outras larguras.
  const k = p.w / 883.89;
  const C = { nome: 150 * k, nasc: 360 * k, ec: 410 * k, mae: 450 * k, reg: 650 * k, valor: 735 * k, car: 795 * k };
  const cpfs = p.items.filter((i) => CPF_RE.test(i.s.trim()) && i.x < C.nome);
  for (const c of cpfs) {
    const r = p.items.filter((i) => Math.abs(i.y - c.y) <= 4 && i !== c).sort((a, b) => a.x - b.x);
    const col = (x0: number, x1: number) => clean(r.filter((i) => i.x >= x0 && i.x < x1).map((i) => i.s).join(" "));
    let nasc = col(C.nasc, C.ec);
    let ec = col(C.ec, C.mae);
    const dm = nasc.match(/(\d{2}\/\d{2}\/\d{4})\s*([A-Z]?)/);
    if (dm) {
      nasc = dm[1];
      if (!ec && dm[2]) ec = dm[2];
    }
    let mae = col(C.mae, C.valor);
    let reg = "";
    const rm = mae.match(REG_ANS_BENEF_RE);
    if (rm) {
      reg = rm[0];
      mae = clean(mae.replace(rm[0], ""));
    }
    out.beneficiarios.push({
      cpf: c.s.trim(),
      nome: col(C.nome, C.nasc),
      nascimento: nasc,
      estado_civil: ec,
      nome_mae: mae,
      registro_ans: reg,
      valor: num(col(C.valor, C.car)),
      aproveitamento_carencia: col(C.car, 9999).replace(/[^SN]/gi, "").toUpperCase(),
    });
  }
}

// ---------------------------------------------------------------- assistenciais
function parseAssistencial(p: Page, out: Proposta) {
  const tit = find(p, /CONDI[ÇC][ÕO]ES DO PRODUTO DE ASSIST[ÊE]NCIA/i);
  if (!tit) return;
  const tipo = clean(tit.s.replace(/.*ASSIST[ÊE]NCIA\s*/i, "")) || "—";
  const val = (re: RegExp) => {
    const lbl = find(p, re);
    if (!lbl) return "";
    const inline = clean(lbl.s.replace(re, ""));
    if (inline) return inline;
    return clean(p.items.filter((i) => Math.abs(i.y - lbl.y) <= 3 && i.x > lbl.x).sort((a, b) => a.x - b.x).map((i) => i.s).join(" "));
  };
  const a: Assistencial = {
    tipo,
    nome: val(/^NOME:\s*/i),
    registro: val(/^N[ÚU]MERO DO REGISTRO:\s*/i),
    abrangencia: val(/^ABRANG[ÊE]NCIA GEOGR[ÁA]FICA:\s*/i),
    segmentacao: val(/^SEGMENTA[ÇC][ÃA]O ASSISTENCIAL:\s*/i),
    acomodacao: val(/^PADR[ÃA]O DE ACOMODA[ÇC][ÃA]O:\s*/i),
  };
  if (a.nome && !out.assistenciais.some((x) => x.nome === a.nome && x.registro === a.registro)) out.assistenciais.push(a);
}

// ---------------------------------------------------------------- principal
export function parseProposta(pages: Page[]): Proposta {
  const out: Proposta = {
    numero_proposta: "", data_proposta: null,
    cnpj: "", razao_social: "", nome_fantasia: "", ramo_atividade: "", inscricao_estadual: "",
    endereco: "", complemento: "", bairro: "", cep: "", cidade: "", uf: "", telefone_empresa: "",
    responsavel_nome: "", responsavel_cpf: "", responsavel_cargo: "", responsavel_telefone: "", responsavel_email: "",
    planos: [], total_vidas: null, valor_total: null,
    vendedor_nome: "", vendedor_codigo: "", corretora_nome: "", praca_codigo: "",
    beneficiarios: [], assistenciais: [], avisos: [],
  };

  const dados = pages.find((p) => find(p, /^Nome do plano$/i) && find(p, /^Reg\. ANS$/i));
  if (dados) parseDados(dados, out);
  else out.avisos.push("Página de dados da empresa não encontrada");

  const rep = pages.find((p) => /Nome do vendedor:/i.test(pageText(p)));
  if (rep) parseRepresentante(rep, out);
  else out.avisos.push("Dados do representante não encontrados");

  for (const p of pages) {
    const t = pageText(p);
    if (/BENEFICI[ÁA]RIOS\(AS\) COM TERMO/i.test(t)) parseBeneficiarios(p, out);
    if (/CONDI[ÇC][ÕO]ES DO PRODUTO DE ASSIST[ÊE]NCIA/i.test(t) && /CARACTER[ÍI]STICAS DO PRODUTO/i.test(t)) parseAssistencial(p, out);
  }
  if (!out.numero_proposta) {
    for (const p of pages) {
      const m = pageText(p).match(/N[ºo°]\s*DA PROPOSTA\s*(\d{3,})/i);
      if (m) { out.numero_proposta = m[1]; break; }
    }
  }
  if (!out.beneficiarios.length) out.avisos.push("Nenhum beneficiário encontrado");
  if (out.total_vidas && out.beneficiarios.length && out.total_vidas !== out.beneficiarios.length)
    out.avisos.push(`Total de vidas (${out.total_vidas}) diferente do nº de beneficiários lidos (${out.beneficiarios.length})`);
  return out;
}

/** Extrai as páginas com pdf.js (funciona no navegador e no Node via unpdf). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function extractPages(pdf: any): Promise<Page[]> {
  const pages: Page[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const [, , w, h] = page.view;
    const tc = await page.getTextContent();
    const items: Item[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const it of tc.items as any[]) {
      if (typeof it.str === "string" && it.str.trim()) items.push({ s: it.str, x: it.transform[4], y: it.transform[5] });
    }
    pages.push({ n, w, h, items });
    page.cleanup?.();
  }
  return pages;
}
