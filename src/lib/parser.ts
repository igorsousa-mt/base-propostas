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
  data_vigencia?: string | null; // aaaa-mm-dd (modelo DocuSign)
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
const REG_ANS_BENEF_RE = /\d{3}\.\d{3}\/\d{2}-\d/;
// no modelo DocuSign o registro às vezes vem sem pontuação ("484252199")
const REG_ANS_SOLTO_RE = /(?<![\d.\/-])(?:\d{9}|\d{3}\.\d{3}\/\d{3}|\d{3}\.\d{3}\/\d{2}\d)(?![\d.\/-])/;
// registro com pontuação fora do padrão: "484.252-19-9", "484,252/19-9", "484.252.19/9"
const REG_ANS_FLEX_RE = /(?<!\d)\d{3}[.,]\d{3}[.\/-]\d{2}[.\/-]\d(?!\d)/;
const fmtReg = (d: string) => d.replace(/\D/g, "").replace(/^(\d{3})(\d{3})(\d{2})(\d)$/, "$1.$2/$3-$4");
const fmtCpf = (d: string) => d.replace(/\D/g, "").replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");

export const num = (s: string | undefined | null): number | null => {
  if (!s) return null;
  const t = s.replace(/[^\d,.-]/g, "");
  if (!t) return null;
  // valor digitado com ponto decimal ("1522.02"), comum nos formulários do DocuSign
  if (/^-?\d+\.\d{1,2}$/.test(t)) return Number(t);
  // milhar e decimal com ponto ("1.023.5" = 1.023,50)
  if (/^-?\d{1,3}(\.\d{3})+\.\d{1,2}$/.test(t)) return Number(t.replace(/\.(?=.*\.)/g, ""));
  const v = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(v) ? v : null;
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
// valor em dinheiro digitado à mão (DocuSign): "40853" sem vírgula = 408,53 (centavos colados)
export const moeda = (s: string | undefined | null): number | null => {
  const t = (s || "").replace(/R\$|\s/g, "");
  if (/^\d{5,}$/.test(t)) return Number(t) / 100;
  return num(t);
};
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
  const headers = p.items.filter((i) => /^Nome do plano$/i.test(i.s.trim())).sort((a, b) => b.y - a.y);
  const header = headers[0];
  const B = (x0: number, x1: number, yc: number, tol = 5) => box(p, x0, x1, yc - tol, yc + tol);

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
  const odontoLabel = find(p, /^ODONTOLOGIA$/i);
  const lixo = (i: Item) => !i.s.trim() || /^Assinatura eletr/i.test(i.s) || /^\d+\/\d+$/.test(i.s.trim());
  const zona = (tipo: Plano["tipo"], yTop: number, yBottom: number) => {
    const hdr = headers.find((h) => h.y < yTop && h.y > yBottom);
    if (!hdr) return { vidas: 0, valor: 0 };
    const cols = p.items.filter((i) => Math.abs(i.y - hdr.y) <= 3).sort((a, b) => a.x - b.x).map((h) => ({ key: norm(h.s.trim()), x: h.x }));
    const colOf = (x: number) => {
      let c = cols[0];
      for (const k of cols) if (x >= k.x - 6) c = k;
      return c.key;
    };
    const body = p.items.filter((i) => i.y < hdr.y - 3 && i.y > yBottom && i.y > 20 && !lixo(i));
    let vidas = 0, valor = 0;
    for (const r of rows(body)) {
      const txt = clean(r.map((i) => i.s).join(" "));
      const rec: Record<string, string> = {};
      for (const it of r) {
        const k = colOf(it.x);
        rec[k] = clean((rec[k] || "") + " " + it.s);
      }
      if (/Total Final/i.test(txt)) {
        vidas += num(rec["VIDAS"]) || 0;
        valor += num(rec["TOT/ PLANO"] || rec["TOT/PLANO"]) || 0;
        continue;
      }
      const nome = rec["NOME DO PLANO"];
      if (!nome || /^(ODONTOLOGIA|SAÚDE|SAUDE|NOSSO PLANO)$/i.test(txt)) continue;
      const pl: Plano = {
        tipo, nome,
        reg_ans: (rec["REG. ANS"] || "").replace(/\s/g, ""),
        segmentacao: rec["SEG."] || "", coparticipacao: rec["COPART."] || "", acomodacao: rec["ACOMOD."] || "",
        abrangencia: rec["ABRANG."] || "", vidas: num(rec["VIDAS"]), valor: num(rec["TOT/ PLANO"] || rec["TOT/PLANO"]),
      };
      out.planos.push(pl);
    }
    return { vidas, valor };
  };
  const yOdonto = odontoLabel ? odontoLabel.y : 0;
  const sTot = zona("SAUDE", 9999, yOdonto);
  const oTot = odontoLabel ? zona("ODONTO", yOdonto, 0) : { vidas: 0, valor: 0 };
  const soma = (t: Plano["tipo"], k: "vidas" | "valor") => out.planos.filter((x) => x.tipo === t).reduce((a, b) => a + (b[k] || 0), 0);
  const vidasSaude = sTot.vidas || soma("SAUDE", "vidas");
  const vidasOdonto = oTot.vidas || soma("ODONTO", "vidas");
  out.total_vidas = vidasSaude || vidasOdonto || null;
  const valor = (sTot.valor || soma("SAUDE", "valor")) + (oTot.valor || soma("ODONTO", "valor"));
  out.valor_total = valor ? Math.round(valor * 100) / 100 : null;
}

// ---------------------------------------------------------------- modelo DocuSign (Super Simples preenchido)
// Os valores ficam em posições fixas do formulário (folha 3), sem rótulo ao lado.
type DsExtra = { valor_saude: number | null; valor_odonto: number | null; produtos: Map<string, Plano> };
const dsExtra = new WeakMap<Proposta, DsExtra>();

function parseDadosDocusign(p: Page, pages: Page[], out: Proposta) {
  const em = (y: number, x0 = 0, x1 = 9999, tol = 4) =>
    clean(p.items.filter((i) => Math.abs(i.y - y) <= tol && i.x >= x0 && i.x < x1 && i.s.trim() !== "4").sort((a, b) => a.x - b.x).map((i) => i.s).join(" "));
  // às vezes o número vem digitado com a letra O no lugar do zero ("83235O")
  out.numero_proposta = (p.items.find((i) => i.y > 790 && i.x > 420 && /^[\dO]{5,}$/i.test(i.s.trim()) && /\d{4}/.test(i.s))?.s.trim() || "").replace(/o/gi, "0");
  out.cnpj = em(736, 60, 400);
  out.razao_social = em(723, 60, 600);
  out.nome_fantasia = em(695, 60, 600);
  out.endereco = em(653, 60, 600);
  out.complemento = em(639, 60, 200);
  out.bairro = em(639, 200, 450);
  out.cep = em(639, 450);
  out.cidade = em(625, 60, 250);
  out.uf = em(625, 250, 330);
  out.telefone_empresa = em(625, 330);
  // vigência: "01 DEZEMBRO 2026" na linha do campo Vigência
  const mesV = p.items.find((i) => i.y > 445 && i.y < 475 && MESES.includes(norm(i.s.trim()).toLowerCase().replace("marco", "março")));
  if (mesV) {
    const dia = p.items.filter((i) => Math.abs(i.y - mesV.y) <= 3 && /^\d{1,2}$/.test(i.s.trim()) && i.x < mesV.x && i.x > mesV.x - 40).sort((a, b) => b.x - a.x)[0];
    const ano = p.items.find((i) => Math.abs(i.y - mesV.y) <= 3 && /^20\d{2}$/.test(i.s.trim()) && i.x > mesV.x);
    const mm = MESES.indexOf(norm(mesV.s.trim()).toLowerCase().replace("marco", "março")) + 1;
    if (dia && ano) out.data_vigencia = `${ano.s.trim()}-${String(mm).padStart(2, "0")}-${dia.s.trim().padStart(2, "0")}`;
  }
  if (!out.data_vigencia) {
    const lv = find(p, /^Vig[êe]ncia$/i);
    const dt = lv && p.items.find((i) => Math.abs(i.y - lv.y) <= 18 && i.x > lv.x && /^\d{2}\/\d{2}\/\d{4}$/.test(i.s.trim()));
    if (dt) { const [dd, mm, aa] = dt.s.trim().split("/"); out.data_vigencia = `${aa}-${mm}-${dd}`; }
  }
  out.responsavel_nome = em(555, 60);
  out.responsavel_cpf = fmtCpf(em(541, 60, 300)) || em(541, 60, 300);
  out.responsavel_cargo = em(541, 300);
  out.responsavel_telefone = em(527, 60, 300);
  out.responsavel_email = em(527, 300).toLowerCase();
  const reMoeda = /^(R\$\s?)?(\d{1,3}(\.\d{3})*,\d{2}|\d+\.\d{2}|\d{5,})$/;
  const yVal = p.items.filter((i) => i.y > 415 && i.y < 470 && i.x > 440 && reMoeda.test(i.s.trim())).sort((a, b) => a.y - b.y)[0]?.y ?? 431;
  const v = (x0: number, x1: number) => {
    const it = p.items.filter((i) => Math.abs(i.y - yVal) <= 6 && i.x >= x0 && i.x < x1 && /\d/.test(i.s)).sort((a, b) => a.x - b.x)[0];
    const t = it?.s.trim().replace(/^R\$\s*/, "") || "";
    // "2113.95" (ponto decimal) ou "2.113,95"
    return moeda(t);
  };
  // produtos oferecidos nas folhas 3/4: registro ANS → nome, segmentação, acomodação, fator moderador
  const produtos = new Map<string, Plano>();
  for (const pg of pages.slice(Math.max(0, pages.indexOf(p) - 1), pages.indexOf(p) + 3)) {
    for (const r of pg.items.filter((i) => /^\d{3}\.\d{3}\/\d{2}-\d$/.test(i.s.trim()))) {
      const perto = (dy: number) => clean(pg.items.filter((i) => Math.abs(i.y - (r.y - dy)) <= 4 && Math.abs(i.x - r.x) < 90).sort((a, b) => Math.abs(a.x - r.x) - Math.abs(b.x - r.x))[0]?.s || "");
      const nome = perto(14);
      if (!nome || produtos.has(r.s.trim())) continue;
      const odonto = /ODONTO/i.test(nome);
      produtos.set(r.s.trim(), {
        tipo: odonto ? "ODONTO" : "SAUDE", nome, reg_ans: r.s.trim(),
        segmentacao: perto(28), acomodacao: odonto ? "" : perto(41).replace(/^-$/, ""),
        coparticipacao: odonto ? "" : perto(55), abrangencia: odonto ? "Nacional" : "Grupo de municípios", vidas: 0, valor: 0,
      });
    }
  }
  // versão 2025.5: ficha do produto em "rótulo → valor" (Cód. ANS - Saúde / Nome Comercial / Segmentação …)
  for (const pg of pages.slice(pages.indexOf(p), pages.indexOf(p) + 3)) {
    for (const lbl of pg.items.filter((i) => /^C[óo]d\. ANS/i.test(i.s.trim()))) {
      const valorDe = (re: RegExp, y0: number) => {
        const l = pg.items.filter((i) => re.test(i.s.trim()) && i.y <= y0 + 1 && i.y > y0 - 140 && Math.abs(i.x - lbl.x) < 10).sort((a, b) => b.y - a.y)[0];
        return l ? clean(pg.items.filter((i) => Math.abs(i.y - l.y) <= 3 && i.x > l.x + 60).sort((a, b) => a.x - b.x).map((i) => i.s).join(" ")) : "";
      };
      const regTxt = valorDe(/^C[óo]d\. ANS/i, lbl.y);
      const reg = regTxt.match(REG_ANS_BENEF_RE)?.[0] || fmtReg(regTxt.match(REG_ANS_FLEX_RE)?.[0] || regTxt.match(/\d{9}/)?.[0] || "");
      const nome = valorDe(/^Nome Comercial/i, lbl.y);
      // "Nº de Vidas" preenchido indica o produto contratado
      const nv = pg.items.filter((i) => /^N[ºo°] de Vidas/i.test(i.s.trim()) && i.y < lbl.y && i.y > lbl.y - 170 && Math.abs(i.x - lbl.x) < 40).sort((a, b) => b.y - a.y)[0];
      const qtd = nv ? Number(pg.items.find((i) => Math.abs(i.y - nv.y) <= 3 && i.x > nv.x + 30 && i.x < nv.x + 200 && /^\d{1,3}$/.test(i.s.trim()))?.s.trim() || 0) : 0;
      if (reg && produtos.has(reg)) { if (qtd) produtos.get(reg)!.vidas = qtd; continue; }
      if (!reg || !nome) continue;
      const odonto = /ODONTO/i.test(nome);
      const cap = (t: string) => t.toLowerCase().replace(/(^|[\s+/])\S/g, (m) => m.toUpperCase());
      produtos.set(reg, {
        tipo: odonto ? "ODONTO" : "SAUDE", nome, reg_ans: reg, segmentacao: cap(valorDe(/^Segmenta/i, lbl.y)),
        acomodacao: cap(valorDe(/^Acomoda/i, lbl.y)).replace(/^-$/, ""), coparticipacao: valorDe(/^Fator Moderador/i, lbl.y),
        abrangencia: cap(valorDe(/^Abrang/i, lbl.y)), vidas: qtd, valor: 0,
      });
    }
  }
  if (out.endereco && !/\d/.test(out.endereco)) {
    for (const pg of pages) {
      const rua = pg.items.find((i) => i.y > 470 && i.y < 495 && norm(i.s.trim()) === norm(out.endereco));
      const nro = rua && pg.items.find((i) => Math.abs(i.y - (rua.y - 17)) <= 4 && i.x < 120 && /^\d+[A-Z]?$/.test(i.s.trim()));
      if (nro) { out.endereco = `${out.endereco}, ${nro.s.trim()}`; break; }
    }
  }
  dsExtra.set(out, { valor_saude: v(60, 180), valor_odonto: v(180, 300), produtos });
}

function completarDocusign(out: Proposta, odontoBenef: Beneficiario[]) {
  const ex = dsExtra.get(out);
  if (!ex) return;
  const raiz = (r: string) => r.replace(/\D/g, "").slice(0, 8);
  const acharProduto = (reg: string, tipo: Plano["tipo"]) =>
    ex.produtos.get(reg) || [...ex.produtos.values()].find((x) => x.tipo === tipo && raiz(x.reg_ans) === raiz(reg) && raiz(reg).length === 8);
  // beneficiário sem registro ANS na linha: usa o produto marcado com "Nº de Vidas" (se só houver um)
  const marcados = (tipo: Plano["tipo"]) => [...ex.produtos.values()].filter((x) => x.tipo === tipo && (x.vidas || 0) > 0);
  const add = (lista: Beneficiario[], tipo: Plano["tipo"]) => {
    const m = marcados(tipo);
    for (const b of lista) {
      if (!b.registro_ans && m.length === 1) b.registro_ans = m[0].reg_ans;
      const base = acharProduto(b.registro_ans, tipo);
      if (base && base.reg_ans !== b.registro_ans) {
        out.avisos.push(`Registro ANS ${b.registro_ans} de ${b.nome} corrigido para ${base.reg_ans} (digitado errado na proposta)`);
        b.registro_ans = base.reg_ans;
      }
      const key = b.registro_ans || tipo;
      let pl = out.planos.find((x) => x.tipo === tipo && (x.reg_ans || tipo) === key);
      if (!pl) {
        pl = base ? { ...base, tipo, vidas: 0, valor: 0 } : { tipo, nome: "", reg_ans: b.registro_ans, segmentacao: "", coparticipacao: "", acomodacao: "", abrangencia: "", vidas: 0, valor: 0 };
        out.planos.push(pl);
      }
      pl.vidas = (pl.vidas || 0) + 1;
      pl.valor = Math.round(((pl.valor || 0) + (b.valor || 0)) * 100) / 100;
    }
  };
  add(out.beneficiarios, "SAUDE");
  add(odontoBenef, "ODONTO");
  if (!odontoBenef.length && ex.valor_odonto) {
    const od = [...ex.produtos.values()].find((x) => x.tipo === "ODONTO");
    if (od) out.planos.push({ ...od, vidas: out.beneficiarios.length || null, valor: ex.valor_odonto });
  }
  out.total_vidas = out.beneficiarios.length || odontoBenef.length || null;
  const soma = out.planos.reduce((a, b) => a + (b.valor || 0), 0);
  let total = (ex.valor_saude || 0) + (ex.valor_odonto || 0) || soma;
  if (soma && (total > soma * 3 || total < soma / 3)) {
    out.avisos.push(`Valor da proposta (${total}) não confere com a soma dos beneficiários (${Math.round(soma * 100) / 100}) — usada a soma`);
    total = soma;
  }
  if (total > 500000) { out.avisos.push(`Valor total suspeito (${total}) — conferir no PDF`); total = 0; }
  out.valor_total = total ? Math.round(total * 100) / 100 : null;
  if (/^\d+$/.test(out.corretora_nome)) out.corretora_nome = "";
}

// ---------------------------------------------------------------- praça digitada errada (propostas preenchidas à mão)
const PRACA_CORRIGIDA: Record<string, string> = { "152": "156", "1567": "156", "159": "156", "165": "156", "704": "735", "753": "735", "498A": "49A8", "9060": "9050", "105": "156", "175": "156", "158": "156", "597": "735" };
export const PRACA_OUTRA_CORRETORA = ["5418"];
function corrigirPraca(out: Proposta) {
  // código e nome da representação trocados ("AMELS" no lugar do código e "9050" no lugar do nome)
  if (out.praca_codigo && !/\d/.test(out.praca_codigo) && /^\d{3,4}[A-Z]?$/.test(out.corretora_nome.trim())) {
    [out.praca_codigo, out.corretora_nome] = [out.corretora_nome.trim(), out.praca_codigo];
  }
  const c = PRACA_CORRIGIDA[out.praca_codigo];
  if (c) { out.avisos.push(`Praça ${out.praca_codigo} corrigida para ${c}`); out.praca_codigo = c; }
}

// ---------------------------------------------------------------- representante
function parseRepresentante(p: Page, out: Proposta) {
  const linha = (re: RegExp) => {
    const lbl = find(p, re);
    if (!lbl) return null;
    const cod = p.items.filter((i) => /^C[óo]digo:?$/i.test(i.s.trim()) && Math.abs(i.y - lbl.y) <= 4)[0];
    const rub = p.items.find((i) => /R[úu]brica/i.test(i.s) && Math.abs(i.y - lbl.y) <= 4);
    // campo corrigido no DocuSign: o valor novo é escrito por cima do antigo, na mesma posição — vale o último
    const sobreposto = (i: Item) => { const k = p.items.indexOf(i); return p.items.some((j, m) => m > k && j.s.trim() && Math.abs(j.x - i.x) < 3 && Math.abs(j.y - i.y) < 3); };
    const vals = p.items.filter((i) => i !== lbl && i !== cod && i !== rub && i.y <= lbl.y + 4 && i.y >= lbl.y - 9 && !/:\s*$/.test(i.s.trim()) && !sobreposto(i));
    const xc = cod ? cod.x : 380;
    const nome = clean(vals.filter((i) => i.x > lbl.x + 40 && i.x < xc - 5).sort((a, b) => a.x - b.x).map((i) => i.s).join(" "));
    const codigo = clean(vals.filter((i) => i.x >= xc - 5 && (!rub || i.x < rub.x - 5) && i.x < 520).map((i) => i.s).join(" ")).replace(/^C[óo]digo:?\s*/i, "");
    return { nome, codigo };
  };
  const v = linha(/^Nome do vendedor:?/i);
  if (v) { out.vendedor_nome = v.nome.replace(/^Nome do vendedor:?\s*/i, ""); out.vendedor_codigo = v.codigo.split(" ")[0] || ""; }
  const r = linha(/^Nome da representa[çc][ãa]o:?/i);
  if (r) { out.corretora_nome = r.nome.replace(/^Nome da representa[çc][ãa]o:?\s*/i, "").replace(/\s*\(corretora\)\s*$/i, ""); out.praca_codigo = r.codigo.split(" ")[0] || ""; }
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
function parseBeneficiarios(p: Page, out: Proposta, destino: Beneficiario[] = out.beneficiarios) {
  const hNasc = find(p, /^Dt\.? Nascimento$/i);
  if (hNasc) return parseBeneficiariosCabecalho(p, hNasc, destino);
  // Colunas pelo modelo paisagem (largura ≈ 884). Escala para outras larguras.
  const k = p.w / 883.89;
  const C = { nome: 150 * k, nasc: 360 * k, ec: 410 * k, mae: 450 * k, reg: 650 * k, valor: 735 * k, car: 795 * k };
  // âncora = data de nascimento (às vezes colada no fim do nome quando o nome é longo)
  // data com ano de 4 dígitos, ou de 2 dígitos no modelo DocuSign ("28/04/88")
  const ancoras = p.items.filter((i) => i.x >= C.nome - 10 && i.x < C.ec && /\d{2}[\/.,-]{1,2}\d{2}[\/.,-]{1,2}(\d{4}|\d{2}(?!\d))/.test(i.s) && !/^\d{3}\./.test(i.s.trim()));
  for (const c of ancoras.sort((a, b) => b.y - a.y)) {
    const r = p.items.filter((i) => Math.abs(i.y - c.y) <= 4).sort((a, b) => a.x - b.x);
    const col = (x0: number, x1: number) => clean(r.filter((i) => i.x >= x0 && i.x < x1).map((i) => i.s).join(" "));
    const cpfTxt = col(0, C.nome - 10);
    const cpf = cpfTxt.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/)?.[0] || fmtCpf(cpfTxt.match(/(?<!\d)\d{11}(?!\d)/)?.[0] || "");
    const meio = col(C.nome - 10, C.mae);
    const dm = meio.match(/^(.*?)\s*(\d{2}[\/.,-]{1,2}\d{2}[\/.,-]{1,2}(?:\d{4}|\d{2}))\s*([A-Z]{1,10})?\s*([A-Z])?$/);
    if (!dm) continue;
    const nome = clean(dm[1]).replace(/\s+[TDSC]$/, "");
    let nasc = dm[2].replace(/[\/.,-]+/g, "/");
    if (nasc.length === 8) {
      const yy = Number(nasc.slice(6));
      nasc = nasc.slice(0, 6) + (yy > new Date().getFullYear() % 100 ? 1900 + yy : 2000 + yy);
    }
    const ec = (dm[3] || dm[4] || "").slice(0, 1);
    let mae = col(C.mae, C.valor);
    let reg = "";
    const rm = mae.match(REG_ANS_BENEF_RE) || mae.match(REG_ANS_FLEX_RE) || mae.match(REG_ANS_SOLTO_RE);
    if (rm) {
      reg = fmtReg(rm[0]);
      mae = clean(mae.replace(rm[0], ""));
    }
    // linha válida de beneficiário tem nº de registro ANS ou valor na própria linha
    if (!reg && moeda(col(C.valor, C.car)) == null) continue;
    if (!nome || destino.some((b) => b.nome === nome && b.nascimento === nasc && (!cpf || !b.cpf || b.cpf === cpf))) continue;
    destino.push({
      cpf, nome, nascimento: nasc, estado_civil: ec, nome_mae: mae, registro_ans: reg,
      valor: moeda(col(C.valor, C.car)),
      aproveitamento_carencia: col(C.car, 9999).replace(/[^SN]/gi, "").toUpperCase().slice(0, 1),
    });
  }
  // linhas sem data de nascimento preenchida (acontece no DocuSign): âncora = CPF + registro ANS/valor na mesma linha
  const cpfs = p.items.filter((i) => i.x < C.nome - 10 && /^(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})$/.test(i.s.trim()));
  for (const c of cpfs.sort((a, b) => b.y - a.y)) {
    const r = p.items.filter((i) => Math.abs(i.y - c.y) <= 4).sort((a, b) => a.x - b.x);
    const col = (x0: number, x1: number) => clean(r.filter((i) => i.x >= x0 && i.x < x1).map((i) => i.s).join(" "));
    const cpf = c.s.includes(".") ? c.s.trim() : fmtCpf(c.s.trim());
    if (destino.some((b) => b.cpf === cpf)) continue;
    const meio = col(C.nome - 10, C.mae);
    if (/\d{2}[\/.,-]\d{2}[\/.,-]\d{2}/.test(meio)) continue; // tem data: já tratada acima
    const dm = meio.match(/^(.*?)(?:\s+([A-Z]))?$/);
    const nome = clean(dm?.[1] || "");
    let mae = col(C.mae, C.valor);
    const rm = mae.match(REG_ANS_BENEF_RE) || mae.match(REG_ANS_FLEX_RE) || mae.match(REG_ANS_SOLTO_RE);
    const valor = moeda(col(C.valor, C.car));
    if (!rm || valor == null || !nome || /\d/.test(nome)) continue;
    mae = clean(mae.replace(rm[0], ""));
    destino.push({
      cpf, nome, nascimento: "", estado_civil: dm?.[2] || "", nome_mae: mae, registro_ans: fmtReg(rm[0]), valor,
      aproveitamento_carencia: col(C.car, 9999).replace(/[^SN]/gi, "").toUpperCase().slice(0, 1),
    });
  }
}

// Variante com cabeçalho na própria página: CPF | Nome | Tipo | Dt Nascimento | Estado Civil | Nome da mãe | Num Reg ANS | Valor | Carência
function parseBeneficiariosCabecalho(p: Page, hNasc: Item, destino: Beneficiario[]) {
  const h = (re: RegExp) => p.items.find((i) => Math.abs(i.y - hNasc.y) <= 3 && re.test(i.s.trim()))?.x;
  const X = {
    nome: h(/^Nome Titular/i) ?? 120, tipo: h(/^Tipo$/i), nasc: hNasc.x, ec: h(/^Estado Civil$/i) ?? hNasc.x + 60,
    mae: h(/^Nome da m[ãa]e$/i) ?? hNasc.x + 115, reg: h(/^Num Reg ANS$/i) ?? 680, valor: h(/^Valor$/i) ?? 745, car: h(/^Car[êe]ncia$/i) ?? 790,
  };
  const corpo = p.items.filter((i) => i.y < hNasc.y - 3);
  for (const r of rows(corpo)) {
    const col = (x0: number, x1: number) => clean(r.filter((i) => i.x >= x0 - 5 && i.x < x1 - 5).map((i) => i.s).join(" "));
    const nasc = col(X.nasc, X.ec).match(/\d{2}\/\d{2}\/\d{4}/)?.[0];
    const nome = col(X.nome, X.tipo ?? X.nasc);
    if (!nasc || !nome) continue;
    const cpfTxt = col(0, X.nome);
    const regTxt = col(X.reg, X.valor);
    const reg = regTxt.match(REG_ANS_BENEF_RE)?.[0] || fmtReg(regTxt.match(REG_ANS_FLEX_RE)?.[0] || regTxt.match(/\d{9}/)?.[0] || "");
    if (destino.some((b) => b.nome === nome && b.nascimento === nasc)) continue;
    destino.push({
      cpf: cpfTxt.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/)?.[0] || fmtCpf(cpfTxt.match(/\d{11}/)?.[0] || ""),
      nome, nascimento: nasc, estado_civil: col(X.ec, X.mae).slice(0, 1), nome_mae: col(X.mae, X.reg), registro_ans: reg,
      valor: moeda(col(X.valor, X.car)), aproveitamento_carencia: col(X.car, 9999).replace(/[^SN]/gi, "").toUpperCase().slice(0, 1),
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
  // modelo "Contratação Super Simples" assinado no DocuSign (formulário preenchido, sem rótulos ao lado dos valores)
  const ds = !dados ? pages.find((p) => find(p, /^03 - Dados do respons[áa]vel/i) && find(p, /^04 - Porte da Empresa/i)) : undefined;
  if (dados) parseDados(dados, out);
  else if (ds) parseDadosDocusign(ds, pages, out);
  else out.avisos.push("Página de dados da empresa não encontrada");

  const odontoBenef: Beneficiario[] = [];
  const rep = pages.find((p) => /Nome do vendedor:/i.test(pageText(p)));
  if (rep) parseRepresentante(rep, out);
  else out.avisos.push("Dados do representante não encontrados");
  corrigirPraca(out);

  for (const p of pages) {
    const t = pageText(p);
    // página de beneficiários: paisagem, com nº de registro ANS por linha (modelos GNDI, Hapvida e Super Simples)
    const ehBenef = /BENEFICI[ÁA]RIOS\(AS\) COM TERMO/i.test(t) ||
      (p.w > p.h && p.items.some((i) => i.x > p.w * 0.7 && (REG_ANS_BENEF_RE.test(i.s) || (ds && (REG_ANS_SOLTO_RE.test(i.s.trim()) || REG_ANS_FLEX_RE.test(i.s.trim())))))) ||
      // DocuSign com a coluna de registro ANS em branco: data de nascimento + valor na mesma linha
      (!!ds && p.w > p.h && p.items.some((v) => v.x > p.w * 0.75 && /^\d{1,3}(\.\d{3})*,\d{2}$/.test(v.s.trim()) &&
        p.items.some((d) => Math.abs(d.y - v.y) <= 4 && d.x < p.w * 0.5 && /\d{2}[\/.-]\d{2}[\/.-]\d{2,4}/.test(d.s))));
    // DocuSign: a página de beneficiários do odonto repete as mesmas pessoas (não são vidas novas)
    if (ehBenef && ds && p.items.some((i) => /^ODONTOLOGIA$/i.test(i.s.trim()) && i.y > p.h * 0.8)) parseBeneficiarios(p, out, odontoBenef);
    else if (ehBenef) parseBeneficiarios(p, out);
    if (/CONDI[ÇC][ÕO]ES DO PRODUTO DE ASSIST[ÊE]NCIA/i.test(t) && /CARACTER[ÍI]STICAS DO PRODUTO/i.test(t)) parseAssistencial(p, out);
  }
  if (!out.numero_proposta) {
    for (const p of pages) {
      const m = pageText(p).match(/N[ºo°]\s*DA PROPOSTA\s*(\d{3,})/i);
      if (m) { out.numero_proposta = m[1]; break; }
    }
  }
  if (ds) completarDocusign(out, odontoBenef);
  if (!out.beneficiarios.length) out.avisos.push("Nenhum beneficiário encontrado");
  if (out.total_vidas && out.beneficiarios.length && out.total_vidas !== out.beneficiarios.length)
    out.avisos.push(`Total de vidas (${out.total_vidas}) diferente do nº de beneficiários lidos (${out.beneficiarios.length})`);
  return out;
}

/** Um envelope DocuSign pode trazer mais de uma proposta no mesmo PDF (ex.: 828562 + 828563).
 *  Separa pelo início de cada proposta e lê cada uma; nos demais casos devolve só uma. */
export function parsePropostas(pages: Page[]): Proposta[] {
  const ehDados = (p: Page) => !!(find(p, /^03 - Dados do respons[áa]vel/i) && find(p, /^04 - Porte da Empresa/i));
  const numero = (p: Page) => (p.items.filter((i) => i.y > 790 && /^[\dO]{5,}$/i.test(i.s.trim()) && /\d{4}/.test(i.s)).map((i) => i.s.trim())[0] || "").replace(/o/gi, "0");
  const idx: number[] = [];
  let ult = "";
  pages.forEach((p, i) => {
    if (!ehDados(p)) return;
    const n = numero(p);
    if (n && n !== ult) { idx.push(i); ult = n; }
  });
  if (idx.length < 2) return [parseProposta(pages)];
  const off = idx[0];
  const ini = idx.map((i) => i - off);
  return ini.map((a, k) => parseProposta(pages.slice(a, k + 1 < ini.length ? ini[k + 1] : pages.length)));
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
