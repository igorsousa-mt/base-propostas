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
    <main className="min-h-screen grid place-items-center bg-slate-50">
      <form onSubmit={entrar} className="w-80 bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Base de Propostas</h1>
          <p className="text-sm text-slate-500">Acesso restrito</p>
        </div>
        <input
          type="password"
          autoFocus
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          placeholder="Senha"
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
        />
        {erro && <p className="text-sm text-red-600">{erro}</p>}
        <button disabled={load} className="w-full bg-orange-600 hover:bg-orange-700 text-white rounded-lg py-2 text-sm font-medium disabled:opacity-60">
          {load ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
