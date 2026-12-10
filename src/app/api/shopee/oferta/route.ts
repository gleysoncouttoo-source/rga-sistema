// Oferta Relâmpago automática (Vercel Cron, 1x por dia): cria as ofertas dos próximos horários livres copiando a última da loja.
import { NextResponse } from "next/server";
import { duplicarOfertas } from "@/lib/shopeeOferta";

export const maxDuration = 300;

export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const r = await duplicarOfertas();
  return NextResponse.json({ ok: !r.erro, ...r }, { status: r.erro ? 500 : 200 });
}
