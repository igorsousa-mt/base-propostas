"use client";
import { useState } from "react";

export default function Login() {
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [load, setLoad] = useState(false);
  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setLoad(true);
    setErro("");
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ senha }) });
    setLoad(false);
    if (r.ok) location.href = "/";
    else setErro("Senha incorreta");
  }
  return (
    <main className="faixa-marca min-h-screen grid place-items-center px-4">
      <form onSubmit={entrar} className="w-full max-w-sm bg-white rounded-2xl p-8 shadow-2xl shadow-black/30 space-y-5">
        <div className="flex flex-col items-center text-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/amels-logo.svg" alt="Amel's Conceito" className="h-16 w-auto" />
          <div>
            <h1 className="text-lg font-semibold text-navy">Base de Propostas</h1>
            <p className="text-sm text-slate-500">Acesso restrito</p>
          </div>
        </div>
        <input
          type="password"
          autoFocus
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          placeholder="Senha"
          className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-laranja"
        />
        {erro && <p className="text-sm text-red-600">{erro}</p>}
        <button disabled={load} className="w-full bg-laranja hover:bg-laranja-escuro text-white rounded-lg py-2.5 text-sm font-medium disabled:opacity-60">
          {load ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
