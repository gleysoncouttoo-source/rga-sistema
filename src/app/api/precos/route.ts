// Preços de representante para a Área do representante do site.
// GET /api/precos  com cabeçalho  Authorization: Bearer <SITE_API_TOKEN>
// { "precos": [{ "codigo": "FM-EXT400LO900", "atacado_avista": 38.69, "cartao": 40.69, "parcelado_atacado": 42.9 }], "gerado_em": "..." }
import { NextResponse } from "next/server";
import { siteAutorizado, precosParaSite, marcarLeituraSite } from "@/lib/precosSite";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!siteAutorizado(req)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const precos = await precosParaSite();
  await marcarLeituraSite();
  return NextResponse.json({ precos, gerado_em: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
