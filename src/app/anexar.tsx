"use client";
import { useEffect, useState } from "react";
import { extractPages, parseProposta, type Proposta } from "@/lib/parser";
import { praca } from "@/lib/pracas";
import { Detalhe } from "./base";

const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function nomeArquivo(p: Proposta) {
  const nome = (p.razao_social || p.responsavel_nome || "SEM NOME").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  const dt = p.data_proposta ? new Date(p.data_proposta + "T12:00:00") : new Date();
  return `${p.numero_proposta} - ${nome} - ${MESES[dt.getMonth()]}_${dt.getFullYear()}.pdf`;
}

function toBase64(f: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(f);
  });
}

export default function Anexar({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [p, setP] = useState<Proposta | null>(null);
  const [etapa, setEtapa] = useState<"escolher" | "lendo" | "revisar" | "salvando">("escolher");
  const [erro, setErro] = useState("");
  type Dup = { id: number; numero_proposta: string; titular: string | null; razao_social: string | null; origem: string; data: string | null; praca_codigo: string | null };
  const [dup, setDup] = useState<Dup | null>(null);
  const [checando, setChecando] = useState(false);
  const numero = p?.numero_proposta || "";
  useEffect(() => {
    if (!numero) { setDup(null); return; }
    setChecando(true);
    const t = setTimeout(async () => {
      const r = await fetch(`/api/propostas/existe?numero=${encodeURIComponent(numero)}`).then((x) => x.json()).catch(() => ({ existe: false }));
      setDup(r.existe ? r.proposta : null);
      setChecando(false);
    }, 300);
    return () => clearTimeout(t);
  }, [numero]);

  async function ler(f: File) {
    setFile(f);
    setErro("");
    setEtapa("lendo");
    try {
      const { getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(await f.arrayBuffer()));
      const r = parseProposta(await extractPages(pdf));
      await pdf.loadingTask.destroy().catch(() => {});
      setP(r);
      setEtapa("revisar");
    } catch (e) {
      setErro("Não consegui ler esse PDF: " + (e as Error).message);
      setEtapa("escolher");
    }
  }

  async function salvar() {
    if (!p || !file) return;
    if (!p.numero_proposta) return setErro("Informe o número da proposta.");
    if (dup) return setErro(`A proposta ${dup.numero_proposta} já está na base.`);
    setEtapa("salvando");
    setErro("");
    try {
      let drive: { id?: string; url?: string; nome?: string } = {};
      const tk = await fetch("/api/drive-token").then((r) => r.json());
      if (tk.url) {
        const nome = nomeArquivo(p);
        const r = await fetch(tk.url, {
          method: "POST",
          body: JSON.stringify({ action: "upload", token: tk.token, pasta: praca(p.praca_codigo).pasta, nome, numero: p.numero_proposta, base64: await toBase64(file) }),
        });
        const j = await r.json();
        if (!j.ok) throw new Error("Drive: " + (j.error || "falha no envio"));
        drive = { id: j.id, url: j.url, nome };
      } else throw new Error(tk.error || "Drive não configurado");
      const r = await fetch("/api/propostas", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dados: p, origem: "manual", drive_file_id: drive.id, drive_url: drive.url, arquivo_nome: drive.nome }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Erro ao salvar");
      onSaved();
    } catch (e) {
      setErro((e as Error).message);
      setEtapa("revisar");
    }
  }

  const set = (k: keyof Proposta, v: string) =>
    setP((o) => (o ? { ...o, [k]: k === "total_vidas" || k === "valor_total" ? (v === "" ? null : Number(v.replace(",", "."))) : v } : o));

  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-start justify-center overflow-y-auto py-10" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-[min(1100px,95vw)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <h2 className="font-semibold text-navy flex items-center gap-2">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/amels-simbolo.svg" alt="" className="h-6 w-6" />Anexar proposta</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none">×</button>
        </div>
        <div className="p-5 space-y-4">
          {(etapa === "escolher" || etapa === "lendo") && (
            <label className="block border-2 border-dashed border-slate-300 rounded-xl p-10 text-center cursor-pointer hover:border-laranja hover:bg-creme"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) ler(f); }}>
              <input type="file" accept="application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && ler(e.target.files[0])} />
              <div className="text-slate-700 font-medium">{etapa === "lendo" ? `Lendo ${file?.name}…` : "Clique ou arraste o PDF da proposta"}</div>
              <div className="text-xs text-slate-500 mt-1">As informações são lidas automaticamente — você revisa antes de salvar.</div>
            </label>
          )}

          {p && (etapa === "revisar" || etapa === "salvando") && (
            <>
              <div className="text-sm text-slate-600">Arquivo: <b>{file?.name}</b>. Confira os campos principais (dá pra corrigir aqui):</div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                {([
                  ["numero_proposta", "Nº proposta"], ["data_proposta", "Data (aaaa-mm-dd)"], ["cnpj", "CNPJ"], ["razao_social", "Razão social"],
                  ["praca_codigo", "Cód. praça"], ["vendedor_nome", "Vendedor"], ["vendedor_codigo", "Cód. vendedor"],
                  ["total_vidas", "Total de vidas"], ["valor_total", "Valor total"],
                ] as [keyof Proposta, string][]).map(([k, l]) => (
                  <label key={k} className={k === "razao_social" ? "md:col-span-2" : ""}>
                    <span className="text-xs text-slate-500">{l}</span>
                    <input value={String(p[k] ?? "")} onChange={(e) => set(k, e.target.value)}
                      className={`w-full border rounded-lg px-2 py-1.5 text-sm ${!p[k] && p[k] !== 0 ? "border-amber-400 bg-amber-50" : "border-slate-300"}`} />
                  </label>
                ))}
              </div>
              {dup && (
                <div className="rounded-lg bg-red-50 ring-1 ring-red-200 text-red-800 px-4 py-3 text-sm">
                  <b>Esta proposta já está na base</b> — não é possível adicionar de novo para evitar duplicidade.
                  <div className="text-xs mt-1 text-red-700">
                    Nº {dup.numero_proposta} · {dup.titular || dup.razao_social} · {dup.data || "sem data"} · praça {dup.praca_codigo || "—"} · {dup.origem === "planium" ? "veio da Planium" : "anexada manualmente"}
                  </div>
                </div>
              )}
              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                Será salvo no Drive como <b className="font-mono">{nomeArquivo(p)}</b> na pasta <b>BITIX CONTRATOS / {praca(p.praca_codigo).pasta}</b>
                <span className="text-slate-400"> (padrão: nº da proposta - razão social - mês_ano; o nome original “{file?.name}” não é usado)</span>
              </div>
              <div className="max-h-[50vh] overflow-y-auto bg-slate-50 rounded-lg p-4 border border-slate-200">
                <Detalhe r={{ dados: p, praca_codigo: p.praca_codigo, praca_nome: praca(p.praca_codigo).nome, status: null, data_vigencia: null, planium_id: null }} />
              </div>
            </>
          )}
          {erro && <p className="text-sm text-red-600">{erro}</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-slate-300">Cancelar</button>
          {p && (
            <button onClick={() => { setP(null); setFile(null); setEtapa("escolher"); }} className="px-4 py-2 text-sm rounded-lg border border-slate-300">Trocar arquivo</button>
          )}
          <button disabled={!p || etapa === "salvando" || !!dup || checando} onClick={salvar}
            className="px-4 py-2 text-sm rounded-lg bg-laranja hover:bg-laranja-escuro text-white font-medium disabled:opacity-50">
            {etapa === "salvando" ? "Salvando…" : "Salvar na base"}
          </button>
        </div>
      </div>
    </div>
  );
}
