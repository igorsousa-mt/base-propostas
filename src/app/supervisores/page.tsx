"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { praca as pracaInfo } from "@/lib/pracas";

type V = { vendedor: string; propostas: number; pracas: string[] | null; ultima: string | null; supervisor: string | null };

export default function Supervisores() {
  const [lista, setLista] = useState<V[] | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"todos" | "sem" | string>("todos");
  const [salvando, setSalvando] = useState<string | null>(null);
  const [colar, setColar] = useState("");
  const [msg, setMsg] = useState("");

  async function carregar() {
    const r = await fetch("/api/supervisores");
    if (r.status === 401) return (location.href = "/login");
    setLista(await r.json());
  }
  useEffect(() => {
    carregar();
  }, []);

  const supervisores = useMemo(() => [...new Set((lista || []).map((v) => v.supervisor).filter(Boolean) as string[])].sort(), [lista]);
  const visiveis = (lista || []).filter(
    (v) =>
      (!busca || v.vendedor.includes(busca.toUpperCase()) || (v.supervisor || "").includes(busca.toUpperCase())) &&
      (filtro === "todos" || (filtro === "sem" ? !v.supervisor : v.supervisor === filtro))
  );
  const semSup = (lista || []).filter((v) => !v.supervisor).length;

  async function salvar(itens: { vendedor: string; supervisor: string }[]) {
    const r = await fetch("/api/supervisores", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itens }) });
    return r.ok ? (await r.json()).atualizados : 0;
  }
  async function definir(v: string, s: string) {
    setSalvando(v);
    await salvar([{ vendedor: v, supervisor: s }]);
    setLista((l) => (l || []).map((x) => (x.vendedor === v ? { ...x, supervisor: s.trim().toUpperCase() || null } : x)));
    setSalvando(null);
  }
  async function importar() {
    const itens = colar
      .split(/\r?\n/)
      .map((l) => l.split(/\t|;/).map((x) => x.trim()))
      .filter((c) => c.length >= 2 && c[0] && !/^vendedor$/i.test(c[0]))
      .map(([vendedor, supervisor]) => ({ vendedor, supervisor }));
    if (!itens.length) return setMsg("Nada para importar — use uma linha por vendedor: VENDEDOR;SUPERVISOR");
    const n = await salvar(itens);
    const nomes = new Set((lista || []).map((v) => v.vendedor));
    const fora = itens.filter((i) => !nomes.has(i.vendedor.toUpperCase().replace(/\s+/g, " "))).length;
    setMsg(`${n} vínculos salvos${fora ? ` · ${fora} nomes ainda não aparecem em nenhuma proposta (ficam guardados para quando aparecerem)` : ""}.`);
    setColar("");
    carregar();
  }

  return (
    <>
      <div className="faixa-marca text-white">
        <div className="max-w-[1100px] mx-auto px-6 py-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/amels-logo-branca.svg" alt="Amel's Conceito" className="h-14 w-auto" />
            <div className="h-10 w-px bg-white/20" />
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Supervisores</h1>
              <p className="text-sm text-white/70">Vincule cada vendedor ao seu supervisor</p>
            </div>
          </div>
          <Link href="/" className="border border-white/25 rounded-lg px-3 py-2 text-sm text-white/90 hover:bg-white/10">← Voltar às propostas</Link>
        </div>
      </div>

      <main className="max-w-[1100px] mx-auto px-6 py-6 space-y-4">
        <section className="grid md:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200/70 p-4 md:col-span-2">
            <div className="flex flex-wrap gap-3 items-end">
              <label className="flex-1 min-w-56">
                <span className="text-xs text-slate-500">Buscar vendedor ou supervisor</span>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-laranja" />
              </label>
              <label>
                <span className="text-xs text-slate-500">Mostrar</span>
                <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className="block border border-slate-300 rounded-lg px-2 py-2 text-sm bg-white">
                  <option value="todos">Todos ({lista?.length ?? "…"})</option>
                  <option value="sem">Sem supervisor ({semSup})</option>
                  {supervisores.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            </div>
            <p className="text-xs text-slate-500 mt-3">
              Digite o nome do supervisor ao lado do vendedor (salva ao sair do campo). Nomes já usados aparecem como sugestão. Apague o campo para desvincular.
            </p>
          </div>
          <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200/70 p-4">
            <div className="text-sm font-semibold text-navy mb-1">Importar de planilha</div>
            <p className="text-xs text-slate-500 mb-2">Cole duas colunas copiadas do Excel/Sheets: <b>vendedor</b> e <b>supervisor</b> (uma linha por vendedor).</p>
            <textarea value={colar} onChange={(e) => setColar(e.target.value)} rows={4} placeholder={"FULANO DE TAL\tSUPERVISOR X\nCICLANO\tSUPERVISOR Y"}
              className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs font-mono" />
            <button onClick={importar} className="mt-2 w-full bg-laranja hover:bg-laranja-escuro text-white rounded-lg py-2 text-sm font-medium">Importar</button>
            {msg && <p className="text-xs text-slate-600 mt-2">{msg}</p>}
          </div>
        </section>

        <datalist id="lista-supervisores">{supervisores.map((s) => <option key={s} value={s} />)}</datalist>

        <section className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200/70 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-navy text-white/80 text-[11px] uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-2">Vendedor</th>
                <th className="text-center px-3 py-2">Praça(s)</th>
                <th className="text-right px-3 py-2">Propostas</th>
                <th className="text-left px-3 py-2 w-80">Supervisor</th>
              </tr>
            </thead>
            <tbody>
              {!lista && <tr><td colSpan={4} className="text-center py-10 text-slate-400">Carregando…</td></tr>}
              {visiveis.map((v) => (
                <tr key={v.vendedor} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium text-navy">{v.vendedor}</td>
                  <td className="px-3 py-2 text-xs text-center text-slate-600">
                    {(v.pracas || []).map((p) => `${p} ${pracaInfo(p).curto}`).join(" · ")}
                  </td>
                  <td className="px-3 py-2 text-right">{v.propostas}</td>
                  <td className="px-3 py-1.5">
                    <input
                      list="lista-supervisores"
                      defaultValue={v.supervisor || ""}
                      onBlur={(e) => e.target.value.trim().toUpperCase() !== (v.supervisor || "") && definir(v.vendedor, e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      placeholder="— sem supervisor —"
                      className={`w-full border rounded-lg px-2 py-1.5 text-sm uppercase ${v.supervisor ? "border-slate-300" : "border-amber-300 bg-amber-50/50"} ${salvando === v.vendedor ? "opacity-50" : ""}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </>
  );
}
