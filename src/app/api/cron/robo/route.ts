import { NextResponse } from "next/server";

// Despertador reserva (Vercel Cron): dispara o robô no GitHub se ele não rodou na última hora.
const REPO = "igorsousa-mt/base-propostas";
const ROBOS: Record<string, { arquivo: string; inputs: Record<string, string> }> = {
  propostas: { arquivo: "robo.yml", inputs: { modo: "diario" } },
  individual: { arquivo: "individual.yml", inputs: {} },
  docusign: { arquivo: "docusign.yml", inputs: {} },
};

export async function GET(req: Request) {
  const cron = process.env.CRON_SECRET;
  if (!cron || req.headers.get("authorization") !== `Bearer ${cron}`) return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  const gh = process.env.GITHUB_DISPATCH_TOKEN;
  if (!gh) return NextResponse.json({ ok: false, motivo: "GITHUB_DISPATCH_TOKEN não configurado" });
  const robo = ROBOS[new URL(req.url).searchParams.get("robo") || "propostas"];
  if (!robo) return NextResponse.json({ error: "robô desconhecido" }, { status: 400 });
  const h = { authorization: `Bearer ${gh}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
  const runs = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${robo.arquivo}/runs?per_page=5`, { headers: h, cache: "no-store" }).then((r) => r.json());
  const recente = (runs.workflow_runs || []).find(
    (r: { created_at: string; status: string }) => r.status !== "completed" || Date.now() - Date.parse(r.created_at) < 50 * 60 * 1000
  );
  if (recente) return NextResponse.json({ ok: true, disparou: false, motivo: "robô já rodou/está rodando nesta hora" });
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${robo.arquivo}/dispatches`, {
    method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ ref: "main", inputs: robo.inputs }),
  });
  return NextResponse.json({ ok: r.status === 204, disparou: r.status === 204, status: r.status });
}
