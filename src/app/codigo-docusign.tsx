"use client";
import { useEffect, useState } from "react";

// Aparece só quando o robô do DocuSign está esperando o código de verificação.
export default function CodigoDocusign() {
  const [aguardando, setAguardando] = useState(false);
  const [destino, setDestino] = useState("");
  const [codigo, setCodigo] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const ver = async () => {
      const r = await fetch("/api/docusign/codigo").then((x) => x.json()).catch(() => ({}));
      setAguardando(!!r.aguardando);
      setDestino(r.destino || "");
    };
    ver();
    const t = setInterval(ver, 15000);
    return () => clearInterval(t);
  }, []);
  if (!aguardando && !msg) return null;
  const enviar = async () => {
    const r = await fetch("/api/docusign/codigo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigo }) });
    const j = await r.json();
    setMsg(r.ok ? "Código enviado ao robô ✔" : j.error || "erro");
    if (r.ok) { setAguardando(false); setCodigo(""); }
  };
  return (
    <div className="mb-4 rounded-xl border border-amarelo bg-amber-50 px-4 py-3 text-sm flex flex-wrap items-center gap-3 shadow">
      {aguardando ? (
        <>
          <span className="font-medium text-navy">O DocuSign pediu um código de verificação{destino ? ` (enviado para ${destino})` : ""}. Digite aqui para o robô continuar:</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="código" className="border rounded-lg px-3 py-1.5 w-32 bg-white" />
          <button onClick={enviar} disabled={!codigo.trim()} className="bg-laranja text-white rounded-lg px-4 py-1.5 font-medium disabled:opacity-50">Enviar</button>
        </>
      ) : (
        <span className="text-navy">{msg}</span>
      )}
    </div>
  );
}
