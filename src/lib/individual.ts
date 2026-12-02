// Leitor do "Resumo" de um orçamento individual (Portal do Corretor Hapvida — digitar_orcamento.faces, aba step5).
// O resumo já vem no HTML da tela de Editar; não é preciso clicar em nada.

export type PessoaInd = {
  nome: string;
  cpf: string;
  nascimento: string;
  idade: number | null;
  sexo: string;
  estado_civil: string;
  nome_mae: string;
  plano: string;
  codigo_plano: string;
  reg_ans: string;
  acomodacao: string;
  segmentacao: string;
  valor_medico: number | null;
  valor_odonto: number | null;
  carencia: string;
  tipo: "TITULAR" | "DEPENDENTE";
};

export type Individual = {
  orcamento: string;
  tipo_contratante: "BENEFICIARIO" | "RESPONSAVEL";
  contratante: PessoaInd & { endereco: string; bairro: string; cep: string; cidade: string; uf: string; celular: string; telefone: string; email: string; cod_cadastro: string };
  beneficiarios: PessoaInd[]; // só quem tem plano (é vida)
  vidas: number;
  valor_planos: number | null;
  valor_desconto: number | null;
  taxa_adesao: number | null;
  valor_liquido: number | null;
  avisos: string[];
};

const ent = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

export const numBR = (s?: string | null): number | null => {
  if (!s) return null;
  let t = s.replace(/[^\d,.-]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); // 1.383,94
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

function linhas(html: string) {
  return ent(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<(div|tr|li|br|h\d|td|th|p|span)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Lê pares "Rótulo:" → valor (valor vazio quando a linha seguinte já é outro rótulo). */
function pares(ls: string[]) {
  const out: [string, string][] = [];
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/^([^:]{2,40}):\s*(.*)$/);
    if (!m) continue;
    let v = m[2];
    if (!v && i + 1 < ls.length && !/^[^:]{2,40}:/.test(ls[i + 1]) && !/^(VISUALIZAR|DEPENDENTES|LISTA DE DEPENDENTES|VALORES)/i.test(ls[i + 1])) {
      v = ls[i + 1];
      i++;
    }
    out.push([m[1].trim().toUpperCase(), v.trim()]);
  }
  return out;
}

function pessoa(p: [string, string][], tipo: PessoaInd["tipo"]): PessoaInd {
  const g = (re: RegExp) => p.find(([k]) => re.test(k))?.[1] || "";
  return {
    nome: g(/^NOME$/), cpf: g(/^CPF$/), nascimento: g(/^DATA NASCIMENTO$/), idade: numBR(g(/^IDADE$/)), sexo: g(/^SEXO$/),
    estado_civil: g(/^ESTADO CIVIL$/), nome_mae: g(/^NOME DA M/), plano: g(/^PLANO$/), codigo_plano: g(/^CODIGO PLANO$/),
    reg_ans: g(/^REG\. ANS$/), acomodacao: g(/^ACOMODA[ÇC][ÃA]O$/), segmentacao: g(/^SEGMENTA/), valor_medico: numBR(g(/^VALOR ASSIST\. M/)),
    valor_odonto: numBR(g(/^VALOR ASSIST\. ODONTO/)), carencia: g(/^CP\. CAR/), tipo,
  };
}

// "RESPONSAVEL SEM DIREITO" é o plano de quem só paga (não é vida). Atenção: plano ambulatorial também traz
// acomodação "SEM DIREITO" (não tem internação) e É vida — por isso olhamos só o nome do plano.
export const semDireito = (p: Pick<PessoaInd, "plano" | "acomodacao">) => /SEM DIREITO/i.test(p.plano);

export function parseResumo(html: string): Individual {
  const i = html.indexOf('id="step5"');
  if (i < 0) throw new Error("resumo (step5) não encontrado na página");
  const fim = html.indexOf("</form>", i);
  const ls = linhas(html.slice(i, fim > 0 ? fim : undefined));
  const avisos: string[] = [];
  const tipo_contratante: Individual["tipo_contratante"] = ls.some((l) => /^RESPONS[ÁA]VEL FINANCEIRO$/i.test(l)) ? "RESPONSAVEL" : "BENEFICIARIO";

  const iLista = ls.findIndex((l) => /^LISTA DE DEPENDENTES/i.test(l));
  const iValores = ls.findIndex((l) => /^VALORES/i.test(l));
  const principal = pares(ls.slice(0, iLista > 0 ? iLista : iValores > 0 ? iValores : ls.length));
  const g = (re: RegExp) => principal.find(([k]) => re.test(k))?.[1] || "";
  const base = pessoa(principal, "TITULAR");
  const contratante = {
    ...base, endereco: [g(/^ENDERE/), g(/^COMPLEMENTO$/)].filter(Boolean).join(" - "), bairro: g(/^BAIRRO$/), cep: g(/^CEP$/),
    cidade: g(/^CIDADE$/), uf: g(/^UF$/), celular: g(/^CELULAR$/), telefone: g(/^TELEFONE$/), email: g(/^E-MAIL$/), cod_cadastro: g(/^C[ÓO]D DE CADASTRO$/),
  };
  const numero = g(/^NUMERO DO OR/).replace(/\D/g, "");

  // detalhes de cada dependente: blocos que começam em "Nome:" depois de "VISUALIZAR / DEPENDENTES"
  const deps: PessoaInd[] = [];
  if (iLista > 0) {
    const trecho = ls.slice(iLista, iValores > iLista ? iValores : ls.length);
    const blocos: string[][] = [];
    for (let k = 0; k < trecho.length; k++) {
      if (/^DEPENDENTES$/i.test(trecho[k]) && /^Nome:/i.test(trecho[k + 1] || "")) blocos.push([]);
      else if (blocos.length) blocos[blocos.length - 1].push(trecho[k]);
    }
    for (const b of blocos) {
      // corta no início da próxima linha da lista (idade numérica sozinha) para não misturar
      const corte = b.findIndex((l, idx) => idx > 2 && /^\d{1,3}$/.test(l) && /^[A-ZÀ-Ú ]{3,}$/i.test(b[idx + 1] || ""));
      const d = pessoa(pares(corte > 0 ? b.slice(0, corte) : b), "DEPENDENTE");
      if (d.nome) deps.push(d);
    }
    // se não houver bloco de detalhe, usa a tabela simples (idade, nome, cpf, plano, valor)
    if (!deps.length && trecho.some((l) => /R\$/.test(l))) avisos.push("dependentes sem bloco de detalhe");
  }

  const beneficiarios = [...(tipo_contratante === "BENEFICIARIO" && !semDireito(base) ? [base] : []), ...deps.filter((d) => !semDireito(d))];
  const val = (re: RegExp) => numBR(ls.find((l) => re.test(l))?.replace(/^[^:]*:\s*(R\$:?)?\s*/i, ""));
  const out: Individual = {
    orcamento: numero, tipo_contratante, contratante, beneficiarios, vidas: beneficiarios.length,
    valor_planos: val(/^Valor total dos planos/i), valor_desconto: val(/^Valor total do desconto/i), taxa_adesao: val(/^Taxa de Ades/i),
    valor_liquido: val(/^Valor l[íi]quido/i), avisos,
  };
  if (!numero) avisos.push("número do orçamento não encontrado no resumo");
  if (!out.vidas) avisos.push("nenhum beneficiário com plano");
  return out;
}
