import { NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";

// Atalho de download: redireciona para o arquivo no Drive.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await ensureSchema();
  const [r] = await sql`SELECT drive_file_id, drive_url FROM propostas WHERE id = ${Number(id)}`;
  if (!r?.drive_file_id) return NextResponse.json({ error: "PDF ainda não está no Drive" }, { status: 404 });
  const view = new URL(req.url).searchParams.has("ver");
  return NextResponse.redirect(
    view ? r.drive_url || `https://drive.google.com/file/d/${r.drive_file_id}/view` : `https://drive.google.com/uc?export=download&id=${r.drive_file_id}`
  );
}
