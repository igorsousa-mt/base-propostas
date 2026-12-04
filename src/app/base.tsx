"use client";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { Proposta } from "@/lib/parser";
import Anexar from "./anexar";
import CodigoDocusign from "./codigo-docusign";
import { praca as pracaInfo } from "@/lib/pracas";

type Row = {
  id: number;
  numero_proposta: string;
  planium_id: number | null;
  origem: string;
  praca_codigo: string | null;
  praca_nome: string | null;
  vendedor_codigo: string | null;
  vendedor_nome: string | null;
  corretora_nome: string | null;
  data_proposta: string | null;
  data_assinatura?: string | null;
  data_cadastro?: string | null;
  codigo_hapvida?: string | null;
  data_vigencia: string | null;
  status: string | null;
  cnpj: string | null;
  razao_social: string | null;
  titular: string | null;
  total_vidas: number | null;
  valor_total: number | null;
  dados: Proposta;
  tem_pdf: boolean;
  supervisor: string | null;
};
type Resp = {
  rows: Row[];
  total: { n: number; vidas: number; valor: number };
  facets: { pracas: { codigo: string; nome: string }[] | null; vendedores: { nome: string; praca: string }[] | null; status: string[] | null; supervisores: { nome: string; vendedores: string[] }[] | null; planos: { nome: string; qtd: number }[] | null };
  page: number;
  size: number;
  robo: { valor: { contas: number; total: number; salvas: number; erros: number }; atualizado: string } | null;
};

export const brl = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataBR = (s: string | null | undefined) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
export const fmtCNPJ = (s: string | null | undefined) => {
  const d = (s || "").replace(/\D/g, "");
  return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : s || "—";
};

const STATUS_COR: Record<string, string> = {
  implantada: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  analise: "bg-amber-50 text-amber-700 ring-amber-200",
  pendencia: "bg-orange-50 text-orange-700 ring-orange-200",
  cancelada: "bg-red-50 text-red-700 ring-red-200",
  devolvida: "bg-slate-100 text-slate-600 ring-slate-200",
};
const STATUS_TXT: Record<string, string> = {
  implantada: "Implantada", analise: "Em análise", pendencia: "Pendência", cancelada: "Cancelada", devolvida: "Devolvida",
};

function Badge({ s }: { s: string | null }) {
  if (!s) return <span className="text-slate-400">—</span>;
  return <span className={`inline-flex whitespace-nowrap px-2 py-0.5 rounded-full text-xs ring-1 ${STATUS_COR[s] || "bg-slate-100 text-slate-600 ring-slate-200"}`}>{STATUS_TXT[s] || s}</span>;
}

export default function Base() {
  const [q, setQ] = useState("");
  const [qDeb, setQDeb] = useState("");
  const [praca, setPraca] = useState("");
  const [vend, setVend] = useState("");
  const [status, setStatus] = useState("");
  const [sup, setSup] = useState("");
  const [plano, setPlano] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [load, setLoad] = useState(true);
  const [aberto, setAberto] = useState<number | null>(null);
  const [anexar, setAnexar] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setQDeb(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [qDeb, praca, vend, status, de, ate, sup, plano]);

  const carregar = useCallback(async () => {
    setLoad(true);
    const sp = new URLSearchParams({ q: qDeb, praca, vendedor: vend, status, de, ate, supervisor: sup, plano, page: String(page), size: "50" });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    const r = await fetch(`/api/propostas?${sp}`);
    if (r.status === 401) return (location.href = "/login");
    setData(await r.json());
    setLoad(false);
  }, [qDeb, praca, vend, status, de, ate, sup, plano, page]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const exportQs = useMemo(() => {
    const sp = new URLSearchParams({ q: qDeb, praca, vendedor: vend, status, de, ate, supervisor: sup, plano, formato: "xlsx" });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    return sp.toString();
  }, [qDeb, praca, vend, status, de, ate, sup, plano]);

  const vendedores = useMemo(
    () => {
      const doSup = sup && sup !== "__sem__" ? new Set(data?.facets.supervisores?.find((x) => x.nome === sup)?.vendedores || []) : null;
      return [...new Set((data?.facets.vendedores || []).filter((v) => (!praca || v.praca === praca) && (!doSup || doSup.has(v.nome))).map((v) => v.nome))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    },
    [data, praca, sup]
  );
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
              <Abas atual="pim" />
              <p className="text-sm text-white/70">
                Planium e propostas anexadas
                {data?.robo && (
                  <span className="ml-2 text-xs text-white/60" title={`${data.robo.valor.contas}/${data.robo.valor.total} acessos OK · ${data.robo.valor.salvas} propostas salvas · ${data.robo.valor.erros} erros`}>
                    · <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle mr-1" />
                    robô atualizou em {new Date(data.robo.atualizado).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    {data.robo.valor.erros > 0 && <span className="text-amarelo"> (com avisos)</span>}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
<a href={`/api/propostas?${exportQs}`} className="border border-white/25 rounded-lg px-3 py-2 text-sm text-white/90 hover:bg-white/10 inline-flex items-center gap-1.5" title="Baixa em Excel tudo o que está filtrado na tela">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3" /></svg>
              Exportar Excel
            </a>
            <button onClick={() => setAnexar(true)} className="bg-laranja hover:bg-laranja-escuro text-white rounded-lg px-4 py-2 text-sm font-medium shadow-lg shadow-black/20">
              + Anexar proposta
            </button>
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
      <CodigoDocusign />
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
        {[
          ["Propostas", data ? data.total.n.toLocaleString("pt-BR") : "…", "bg-navy"],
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
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Empresa, titular, beneficiário, CPF, CNPJ, nº da proposta, vendedor…"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-laranja" />
        </label>
        <Sel label="Praça" value={praca} onChange={(v) => { setPraca(v); setVend(""); }}
          opts={(data?.facets.pracas || []).map((p) => [p.codigo, `${p.codigo} · ${p.nome}`])} />
        <Sel label="Supervisor" value={sup} onChange={(v) => { setSup(v); setVend(""); }}
          opts={[...(data?.facets.supervisores || []).map((x) => [x.nome, x.nome]), ["__sem__", "— Sem supervisor —"]]} />
        <Sel label="Vendedor" value={vend} onChange={setVend} opts={vendedores.map((n) => [n, n])} />
        <Sel label="Plano" value={plano} onChange={setPlano} opts={(data?.facets.planos || []).map((x) => [x.nome, `${x.nome} (${x.qtd})`])} />
        <Sel label="Status" value={status} onChange={setStatus} opts={(data?.facets.status || []).map((s) => [s, STATUS_TXT[s] || s])} />
        <label><span className="text-xs text-slate-500">De</span>
          <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm" /></label>
        <label><span className="text-xs text-slate-500">Até</span>
          <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm" /></label>
      </section>

      <section className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200/70 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-navy text-white/80 text-[11px] uppercase tracking-wider">
            <tr>
              <th className="text-left px-3 py-2 w-8"></th>
              <th className="text-left px-3 py-2">Titular / Empresa</th>
              <th className="text-left px-3 py-2">Nº proposta</th>
              <th className="text-left px-3 py-2">Data</th>
              <th className="text-left px-3 py-2">Plano</th>
              <th className="text-center px-3 py-2">Praça</th>
              <th className="text-left px-3 py-2">Vendedor</th>
              <th className="text-right px-3 py-2">Vidas</th>
              <th className="text-right px-3 py-2">Valor</th>
              <th className="text-left px-3 py-2">Status</th>
              <th className="text-center px-3 py-2">PDF</th>
            </tr>
          </thead>
          <tbody>
            {load && !data && (
              <tr><td colSpan={11} className="text-center py-10 text-slate-400">Carregando…</td></tr>
            )}
            {data?.rows.length === 0 && (
              <tr><td colSpan={11} className="text-center py-10 text-slate-400">Nenhuma proposta encontrada</td></tr>
            )}
            {data?.rows.map((r) => (
              <Fragment key={r.id}>
                <tr onClick={() => setAberto(aberto === r.id ? null : r.id)}
                  className={`border-t border-slate-100 cursor-pointer hover:bg-creme ${aberto === r.id ? "bg-creme" : ""} ${load ? "opacity-60" : ""}`}>
                  <td className="px-3 py-2 text-slate-400">{aberto === r.id ? "▾" : "▸"}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-navy">{r.titular || "—"}</div>
                    <div className="text-xs text-slate-500">{r.razao_social} · {fmtCNPJ(r.cnpj)}</div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.numero_proposta}
                    {r.origem === "docusign" ? <span className="ml-1 text-[10px] px-1 rounded bg-violet-50 text-violet-700 ring-1 ring-violet-200">DocuSign</span>
                      : r.origem !== "planium" && <span className="ml-1 text-[10px] px-1 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200">anexada</span>}
                  </td>
                  <td className="px-3 py-2">{dataBR(r.data_proposta)}</td>
                  <td className="px-3 py-2 text-xs max-w-64" title={r.dados.planos.map((p) => p.nome).join(" + ")}>
                    <div className="leading-snug">{r.dados.planos.filter((p) => p.tipo === "SAUDE").map((p) => p.nome).join(" + ") || "—"}</div>
                    {(r.dados.assistenciais.length > 0 || r.dados.planos.some((p) => p.tipo === "ODONTO")) && (
                      <span className="inline-block mt-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-amarelo/20 text-laranja-escuro ring-1 ring-amarelo/50">+ odonto</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-center whitespace-nowrap">
                    <div className="font-semibold text-navy">{r.praca_codigo || "—"}</div>
                    <div className="text-slate-500">{pracaInfo(r.praca_codigo).curto}</div>
                  </td>
                  <td className="px-3 py-2 text-xs">{r.vendedor_nome}<div className="text-slate-400">{r.vendedor_codigo}</div></td>
                  <td className="px-3 py-2 text-right">{r.total_vidas ?? "—"}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{brl(r.valor_total)}</td>
                  <td className="px-3 py-2"><Badge s={r.status} /></td>
                  <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                    {r.tem_pdf ? (
                      <a href={`/api/pdf/${r.id}`} target="_blank" title="Baixar PDF" className="inline-flex items-center justify-center w-8 h-8 rounded-lg hover:bg-laranja/10 text-laranja">⬇</a>
                    ) : <span className="text-slate-300" title="PDF ainda não está no Drive">—</span>}
                  </td>
                </tr>
                {aberto === r.id && (
                  <tr className="bg-slate-50/70">
                    <td colSpan={11} className="px-6 py-5 border-t border-slate-100"><Detalhe r={r} /></td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        <footer className="flex items-center justify-between px-3 py-2 border-t border-slate-100 text-sm text-slate-500">
          <span>{data ? `${data.total.n.toLocaleString("pt-BR")} propostas` : ""}</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-2 py-1 rounded border border-slate-300 disabled:opacity-40">‹</button>
            <span>{page} / {pages}</span>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="px-2 py-1 rounded border border-slate-300 disabled:opacity-40">›</button>
          </div>
        </footer>
      </section>

      {anexar && <Anexar onClose={() => setAnexar(false)} onSaved={() => { setAnexar(false); carregar(); }} />}
    </main>
    </>
  );
}

export function Sel({ label, value, onChange, opts }: { label: string; value: string; onChange: (v: string) => void; opts: string[][] }) {
  return (
    <label>
      <span className="text-xs text-slate-500">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm max-w-56 bg-white">
        <option value="">Todos</option>
        {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}

export function Campo({ l, v }: { l: string; v?: string | number | null }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{l}</div>
      <div className="text-sm">{v || v === 0 ? v : "—"}</div>
    </div>
  );
}

export function Detalhe({ r }: { r: Pick<Row, "dados" | "praca_codigo" | "praca_nome" | "status" | "data_vigencia" | "planium_id"> & Partial<Pick<Row, "data_proposta" | "data_assinatura" | "data_cadastro" | "codigo_hapvida">> & { supervisor?: string | null } }) {
  const d = r.dados;
  return (
    <div className="space-y-5">
      <div className="grid md:grid-cols-3 gap-5">
        <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4 md:col-span-2">
          <h3 className="font-semibold text-sm mb-3 text-navy">Empresa contratante</h3>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <Campo l="Razão social" v={d.razao_social} />
            <Campo l="CNPJ" v={fmtCNPJ(d.cnpj)} />
            <Campo l="Nome fantasia" v={d.nome_fantasia} />
            <Campo l="Ramo de atividade" v={d.ramo_atividade} />
            <Campo l="Endereço" v={[d.endereco, d.complemento].filter(Boolean).join(" — ")} />
            <Campo l="Bairro" v={d.bairro} />
            <Campo l="Cidade / UF" v={[d.cidade, d.uf].filter(Boolean).join(" / ")} />
            <Campo l="CEP" v={d.cep} />
            <Campo l="Telefone" v={d.telefone_empresa} />
          </div>
          <h3 className="font-semibold text-sm mt-5 mb-3 text-navy">Responsável</h3>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <Campo l="Nome" v={d.responsavel_nome} />
            <Campo l="CPF" v={d.responsavel_cpf} />
            <Campo l="Cargo" v={d.responsavel_cargo} />
            <Campo l="Telefone" v={d.responsavel_telefone} />
            <Campo l="E-mail" v={d.responsavel_email} />
          </div>
        </div>
        <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4">
          <h3 className="font-semibold text-sm mb-3 text-navy">Venda</h3>
          <div className="grid grid-cols-2 gap-3">
            <Campo l="Nº proposta" v={d.numero_proposta} />
            <Campo l="Data da venda (mês)" v={dataBR(r.data_proposta ?? d.data_proposta)} />
            <Campo l="Assinatura" v={dataBR(r.data_assinatura)} />
            <Campo l="Cadastro Hapvida" v={r.data_cadastro ? `${dataBR(r.data_cadastro)}${r.codigo_hapvida ? ` · ${r.codigo_hapvida}` : ""}` : null} />
            <Campo l="Vigência" v={dataBR(r.data_vigencia)} />
            <Campo l="Status" v={r.status ? STATUS_TXT[r.status] || r.status : null} />
            <Campo l="Vendedor" v={d.vendedor_nome} />
            <Campo l="Cód. vendedor" v={d.vendedor_codigo} />
            <Campo l="Supervisor" v={r.supervisor} />
            <Campo l="Praça" v={r.praca_codigo ? `${r.praca_codigo} · ${r.praca_nome}` : null} />
            <Campo l="Corretora" v={d.corretora_nome} />
            <Campo l="Total de vidas" v={d.total_vidas} />
            <Campo l="Valor total" v={brl(d.valor_total)} />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4">
        <h3 className="font-semibold text-sm mb-3 text-navy">Planos</h3>
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500"><tr>
            {["Tipo", "Nome do plano", "Reg. ANS", "Segmentação", "Coparticipação", "Acomodação", "Abrangência", "Vidas", "Valor"].map((h) => (
              <th key={h} className={`text-left py-1 pr-3 font-medium ${h === "Vidas" || h === "Valor" ? "text-right" : ""}`}>{h}</th>))}
          </tr></thead>
          <tbody>
            {d.planos.map((p, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className="py-1.5 pr-3">{p.tipo === "ODONTO" ? "Odonto" : "Saúde"}</td>
                <td className="py-1.5 pr-3 font-medium">{p.nome}</td>
                <td className="py-1.5 pr-3 font-mono text-xs">{p.reg_ans}</td>
                <td className="py-1.5 pr-3">{p.segmentacao}</td>
                <td className="py-1.5 pr-3">{p.coparticipacao}</td>
                <td className="py-1.5 pr-3">{acomod(p.acomodacao)}</td>
                <td className="py-1.5 pr-3">{abrang(p.abrangencia)}</td>
                <td className="py-1.5 pr-3 text-right">{p.vidas ?? "—"}</td>
                <td className="py-1.5 text-right whitespace-nowrap">{brl(p.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.assistenciais.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {d.assistenciais.map((a, i) => (
              <div key={i} className="text-xs rounded-lg bg-amarelo/15 ring-1 ring-amarelo/50 text-navy px-3 py-2">
                <b>Assistencial {a.tipo.toLowerCase()}:</b> {a.nome} · Reg. {a.registro} · {a.abrangencia}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl ring-1 ring-slate-200 p-4">
        <h3 className="font-semibold text-sm mb-3 text-navy">Beneficiários ({d.beneficiarios.length})</h3>
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500"><tr>
            {["CPF", "Nome", "Data de nasc.", "Est. civil", "Nome da mãe", "Valor", "Aprov. carência"].map((h) => (
              <th key={h} className={`text-left py-1 pr-3 font-medium ${h === "Valor" ? "text-right" : ""}`}>{h}</th>))}
          </tr></thead>
          <tbody>
            {d.beneficiarios.map((b, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className="py-1.5 pr-3 font-mono text-xs">{b.cpf}</td>
                <td className="py-1.5 pr-3 font-medium">{b.nome}{i === 0 && <span className="ml-1 text-[10px] text-slate-500">(titular)</span>}</td>
                <td className="py-1.5 pr-3">{b.nascimento}</td>
                <td className="py-1.5 pr-3">{b.estado_civil}</td>
                <td className="py-1.5 pr-3 text-slate-600">{b.nome_mae}</td>
                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{brl(b.valor)}</td>
                <td className="py-1.5">
                  <span className={`text-xs px-1.5 rounded ${b.aproveitamento_carencia === "S" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                    {b.aproveitamento_carencia === "S" ? "Sim" : b.aproveitamento_carencia === "N" ? "Não" : "—"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.avisos?.length > 0 && <p className="text-xs text-amber-700">⚠ {d.avisos.join(" · ")}</p>}
    </div>
  );
}

const acomod = (s: string) => (/^enf/i.test(s) ? "Enfermaria" : /^ap/i.test(s) ? "Apartamento" : s || "—");
const abrang = (s: string) => {
  const t = (s || "").replace(/\s/g, "").toUpperCase();
  return { "G.M": "Grupo de municípios", GM: "Grupo de municípios", "G.E": "Grupo de estados", E: "Estadual", N: "Nacional", M: "Municipal" }[t] || s || "—";
};

export function Abas({ atual }: { atual: "pim" | "individual" }) {
  const a = (k: string) => `px-3 py-1 rounded-full text-xs font-medium ${atual === k ? "bg-white text-navy" : "text-white/80 hover:bg-white/10"}`;
  return (
    <nav className="flex gap-1 mt-1.5 mb-1">
      <Link href="/" className={a("pim")}>PIM · Empresas</Link>
      <Link href="/individual" className={a("individual")}>Individual</Link>
    </nav>
  );
}
