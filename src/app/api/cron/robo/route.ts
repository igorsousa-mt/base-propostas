import { NextResponse } from "next/server";

// Despertador reserva (Vercel Cron): dispara o robô no GitHub se ele não rodou na última hora.
const REPO = "igorsousa-mt/base-propostas";

export async function GET(req: Request) {
  const cron = process.env.CRON_SECRET;
  if (!cron || req.headers.get("authorization") !== `Bearer ${cron}`) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const gh = process.env.GITHUB_DISPATCH_TOKEN;
  if (!gh) return NextResponse.json({ ok: false, motivo: "GITHUB_DISPATCH_TOKEN não configurado" });
  const h = { authorization: `Bearer ${gh}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
  const runs = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/robo.yml/runs?per_page=5`, { headers: h, cache: "no-store" }).then((r) => r.json());
  const recente = (runs.workflow_runs || []).find(
    (r: { created_at: string; status: string }) => r.status !== "completed" || Date.now() - Date.parse(r.created_at) < 50 * 60 * 1000
  );
  if (recente) return NextResponse.json({ ok: true, disparou: false, motivo: "robô já rodou/está rodando nesta hora" });
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/robo.yml/dispatches`, {
    method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ ref: "main", inputs: { modo: "diario" } }),
  });
  return NextResponse.json({ ok: r.status === 204, disparou: r.status === 204, status: r.status });
}
