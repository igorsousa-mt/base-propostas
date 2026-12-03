"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { Individual as Dados, PessoaInd } from "@/lib/individual";
import { praca as pracaInfo } from "@/lib/pracas";
import { Abas, Campo, Sel, brl, dataBR } from "../base";

type Row = {
  orcamento: string;
  praca_codigo: string;
  vendedor_codigo: string | null;
  vendedor_nome: string | null;
  tipo_contratante: "BENEFICIARIO" | "RESPONSAVEL";
  contratante: string | null;
  status: string;
  data_status: string | null;
  data_envio: string | null;
  vencimento: string | null;
  vigencia: string | null;
  plano: string | null;
  vidas: number;
  valor_total: number | null;
  dados: Dados;
  supervisor: string | null;
};
type Resp = {
  rows: Row[];
  total: { n: number; vidas: number; valor: number };
  facets: {
    pracas: { codigo: string; nome: string }[];
    vendedores: { nome: string; praca: string }[] | null;
    supervisores: { nome: string; vendedores: string[] }[] | null;
    planos: { nome: string; qtd: number }[] | null;
  };
  size: number;
  robo: { valor: { pracas: number; ok: number; salvos: number; erros: number }; atualizado: string } | null;
};

const mascara = (cpf: string) => cpf || "—";

export default function Individual() {
  const [q, setQ] = useState("");
  const [qDeb, setQDeb] = useState("");
  const [praca, setPraca] = useState("");
  const [sup, setSup] = useState("");
  const [vend, setVend] = useState("");
  const [plano, setPlano] = useState("");
  const [tipo, setTipo] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [load, setLoad] = useState(true);
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQDeb(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [qDeb, praca, sup, vend, plano, tipo, de, ate]);

  const exportQs = useMemo(() => {
    const sp = new URLSearchParams({ q: qDeb, praca, supervisor: sup, vendedor: vend, plano, tipo, de, ate, formato: "xlsx" });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    return sp.toString();
  }, [qDeb, praca, sup, vend, plano, tipo, de, ate]);

  const carregar = useCallback(async () => {
    setLoad(true);
    const sp = new URLSearchParams({ q: qDeb, praca, supervisor: sup, vendedor: vend, plano, tipo, de, ate, page: String(page), size: "50" });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    const r = await fetch(`/api/individual?${sp}`);
    if (r.status === 401) return (location.href = "/login");
    setData(await r.json());
    setLoad(false);
  }, [qDeb, praca, sup, vend, plano, tipo, de, ate, page]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const vendedores = useMemo(() => {
    const doSup = sup && sup !== "__sem__" ? new Set(data?.facets.supervisores?.find((x) => x.nome === sup)?.vendedores || []) : null;
    return [...new Set((data?.facets.vendedores || []).filter((v) => (!praca || v.praca === praca) && (!doSup || doSup.has(v.nome))).map((v) => v.nome))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [data, praca, sup]);
  const pages = data ? Math.max(1, Math.ceil(data.total.n / data.size)) : 1;

  return (
    <>
      <div className="faixa-marca text-white">
        <div className="max-w-[1400px] mx-auto px-6 pt-6 pb-20">
          <header className="flex flex-wrap items-center gap-4 justify-between">
            <div className="flex items-center gap-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/amels-logo-branca.svg" alt="Amel's Conceito" className="h-16 w-auto" />
              <div className="hidden sm:block h-10 w-px bg-white/20" />
              <div>
                <h1 className="text-xl font-semibold tracking-tight">Base de Propostas</h1>
                <Abas atual="individual" />
                <p className="text-xs text-white/60">
                  Planos individuais PROCESSADOS · Portal do Corretor Hapvida
                  {data?.robo && (
                    <span className="ml-1">
                      · <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle mr-1" />
                      robô atualizou em {new Date(data.robo.atualizado).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                      {data.robo.valor.erros > 0 && <span className="text-amarelo"> (com avisos)</span>}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
            <a href={`/api/individual?${exportQs}`} className="border border-white/25 rounded-lg px-3 py-2 text-sm text-white/90 hover:bg-white/10 inline-flex items-center gap-1.5" title="Baixa em Excel tudo o que está filtrado na tela">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3" /></svg>
              Exportar Excel
            </a>
            <button
              onClick={async () => { await fetch("/api/login", { method: "DELETE" }); location.href = "/login"; }}
              className="border border-white/25 rounded-lg px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              Sair
            </button>
            </div>
          </header>
        </div>
      </div>

      <main className="max-w-[1400px] mx-auto px-6 -mt-14 pb-10">
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          {[
            ["Orçamentos", data ? data.total.n.toLocaleString("pt-BR") : "…", "bg-navy"],
            ["Vidas", data ? data.total.vidas.toLocaleString("pt-BR") : "…", "bg-amarelo"],
            ["Valor total", data ? brl(data.total.valor) : "…", "bg-laranja"],
          ].map(([l, v, cor]) => (
            <div key={l} className="relative overflow-hidden bg-white rounded-2xl px-5 py-4 shadow-sm ring-1 ring-slate-200/70">
              <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${cor}`} />
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{l}</div>
              <div className="text-2xl font-semibold text-navy mt-1">{v}</div>
            </div>
          ))}
        </section>

        <section className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200/70 p-4 mb-4 flex flex-wrap gap-3 items-end">
          <label className="flex-1 min-w-64">
            <span className="text-xs text-slate-500">Buscar</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, CPF, nº do orçamento, vendedor…"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-laranja" />
          </label>
          <Sel label="Praça" value={praca} onChange={(v) => { setPraca(v); setVend(""); }} opts={(data?.facets.pracas || []).map((p) => [p.codigo, `${p.codigo} · ${p.nome}`])} />
          <Sel label="Supervisor" value={sup} onChange={(v) => { setSup(v); setVend(""); }}
            opts={[...(data?.facets.supervisores || []).map((x) => [x.nome, x.nome]), ["__sem__", "— Sem supervisor —"]]} />
          <Sel label="Vendedor" value={vend} onChange={setVend} opts={vendedores.map((n) => [n, n])} />
          <Sel label="Plano" value={plano} onChange={setPlano} opts={(data?.facets.planos || []).map((x) => [x.nome, `${x.nome} (${x.qtd})`])} />
          <Sel label="Contratante" value={tipo} onChange={setTipo} opts={[["BENEFICIARIO", "Beneficiário titular"], ["RESPONSAVEL", "Responsável financeiro"]]} />
          <label><span className="text-xs text-slate-500">Processado de</span>
            <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm" /></label>
          <label><span className="text-xs text-slate-500">até</span>
            <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm" /></label>
        </section>

        <section className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200/70 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-navy text-white/80 text-[11px] uppercase tracking-wider">
              <tr>
                <th className="w-8"></th>
                <th className="text-left px-3 py-2">Contratante</th>
                <th className="text-left px-3 py-2">Orçamento</th>
                <th className="text-left px-3 py-2">Processado</th>
                <th className="text-left px-3 py-2">Plano</th>
                <th className="text-center px-3 py-2">Praça</th>
                <th className="text-left px-3 py-2">Vendedor</th>
                <th className="text-right px-3 py-2">Vidas</th>
                <th className="text-right px-3 py-2">Valor</th>
              </tr>
            </thead>
            <tbody>
              {load && !data && <tr><td colSpan={9} className="text-center py-10 text-slate-400">Carregando…</td></tr>}
              {data?.rows.length === 0 && <tr><td colSpan={9} className="text-center py-10 text-slate-400">Nenhum orçamento encontrado</td></tr>}
              {data?.rows.map((r) => (
                <Fragment key={r.orcamento}>
                  <tr onClick={() => setAberto(aberto === r.orcamento ? null : r.orcamento)}
                    className={`border-t border-slate-100 cursor-pointer hover:bg-creme ${aberto === r.orcamento ? "bg-creme" : ""} ${load ? "opacity-60" : ""}`}>
                    <td className="px-3 py-2 text-slate-400">{aberto === r.orcamento ? "▾" : "▸"}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-navy">{r.contratante || "—"}</div>
                      <div className="text-xs text-slate-500">
                        {r.tipo_contratante === "RESPONSAVEL" ? "Responsável financeiro" : "Beneficiário titular"}
                        {r.dados.beneficiarios.length > (r.tipo_contratante === "BENEFICIARIO" ? 1 : 0) &&
                          ` · ${r.dados.beneficiarios.filter((b) => b.tipo === "DEPENDENTE").length} dependente(s)`}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.orcamento}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{dataBR(r.data_status)}</td>
                    <td className="px-3 py-2 text-xs max-w-64"><div className="leading-snug">{r.plano || "—"}</div></td>
                    <td className="px-3 py-2 text-xs text-center whitespace-nowrap">
                      <div className="font-semibold text-navy">{r.praca_codigo}</div>
                      <div className="text-slate-500">{pracaInfo(r.praca_codigo).curto}</div>
                    </td>
                    <td className="px-3 py-2 text-xs">{r.vendedor_nome}<div className="text-slate-400">{r.supervisor ? `Sup. ${r.supervisor}` : r.vendedor_codigo}</div></td>
                    <td className="px-3 py-2 text-right">{r.vidas}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{brl(r.valor_total)}</td>
                  </tr>
                  {aberto === r.orcamento && (
                    <tr className="bg-slate-50/70"><td colSpan={9} className="px-6 py-5 border-t border-slate-100"><Detalhe r={r} /></td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <footer className="flex items-center justify-between px-3 py-2 border-t border-slate-100 text-sm text-slate-500">
            <span>{data ? `${data.total.n.toLocaleString("pt-BR")} orçamentos` : ""}</span>
            <div className="flex items-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-2 py-1 rounded border border-slate-300 disabled:opacity-40">‹</button>
              <span>{page} / {pages}</span>
              <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="px-2 py-1 rounded border border-slate-300 disabled:opacity-40">›</button>
            </div>
          </footer>
        </section>
      </main>
    </>
  );
}

function Detalhe({ r }: { r: Row }) {
  const c = r.dados.contratante;
  return (
    <div className="space-y-5">
      <div className="grid md:grid-cols-3 gap-5">
        <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4 md:col-span-2">
          <h3 className="font-semibold text-sm mb-3 text-navy">{r.tipo_contratante === "RESPONSAVEL" ? "Responsável financeiro (sem plano — não conta como vida)" : "Beneficiário titular"}</h3>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <Campo l="Nome" v={c.nome} />
            <Campo l="CPF" v={mascara(c.cpf)} />
            <Campo l="Nascimento" v={c.nascimento} />
            <Campo l="Sexo" v={c.sexo} />
            <Campo l="Estado civil" v={c.estado_civil} />
            <Campo l="Nome da mãe" v={c.nome_mae} />
            <Campo l="Endereço" v={c.endereco} />
            <Campo l="Bairro" v={c.bairro} />
            <Campo l="Cidade / UF" v={[c.cidade, c.uf].filter(Boolean).join(" / ")} />
            <Campo l="CEP" v={c.cep} />
            <Campo l="Celular" v={c.celular || c.telefone} />
            <Campo l="E-mail" v={c.email} />
          </div>
        </div>
        <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4">
          <h3 className="font-semibold text-sm mb-3 text-navy">Venda</h3>
          <div className="grid grid-cols-2 gap-3">
            <Campo l="Orçamento" v={r.orcamento} />
            <Campo l="Status" v={r.status} />
            <Campo l="Processado em" v={dataBR(r.data_status)} />
            <Campo l="Envio SMS" v={dataBR(r.data_envio)} />
            <Campo l="Vencimento" v={r.vencimento} />
            <Campo l="Vigência" v={r.vigencia} />
            <Campo l="Vendedor" v={r.vendedor_nome} />
            <Campo l="Cód. vendedor" v={r.vendedor_codigo} />
            <Campo l="Supervisor" v={r.supervisor} />
            <Campo l="Praça" v={`${r.praca_codigo} · ${pracaInfo(r.praca_codigo).nome}`} />
            <Campo l="Vidas" v={r.vidas} />
            <Campo l="Valor líquido" v={brl(r.dados.valor_liquido ?? r.valor_total)} />
          </div>
        </div>
      </div>
      <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4">
        <h3 className="font-semibold text-sm mb-3 text-navy">Beneficiários — vidas ({r.dados.beneficiarios.length})</h3>
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500"><tr>
            {["Tipo", "Nome", "CPF", "Nascimento", "Plano", "Reg. ANS", "Acomodação", "Valor médico", "Valor odonto"].map((h) => (
              <th key={h} className={`text-left py-1 pr-3 font-medium ${/Valor/.test(h) ? "text-right" : ""}`}>{h}</th>))}
          </tr></thead>
          <tbody>
            {r.dados.beneficiarios.map((b: PessoaInd, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className="py-1.5 pr-3 text-xs">{b.tipo === "TITULAR" ? "Titular" : "Dependente"}</td>
                <td className="py-1.5 pr-3 font-medium">{b.nome}</td>
                <td className="py-1.5 pr-3 font-mono text-xs">{mascara(b.cpf)}</td>
                <td className="py-1.5 pr-3">{b.nascimento}</td>
                <td className="py-1.5 pr-3 text-xs">{b.plano}</td>
                <td className="py-1.5 pr-3 font-mono text-xs">{b.reg_ans}</td>
                <td className="py-1.5 pr-3">{b.acomodacao}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{brl(b.valor_medico)}</td>
                <td className="py-1.5 text-right whitespace-nowrap">{brl(b.valor_odonto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.dados.avisos?.length > 0 && <p className="text-xs text-amber-700">⚠ {r.dados.avisos.join(" · ")}</p>}
    </div>
  );
}
