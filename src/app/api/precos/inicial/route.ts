// Carga inicial (uma vez): o site manda a tabela de preços que tem hoje e o sistema guarda
// só nos produtos que ainda não têm preço de representante. Assim nada muda para os representantes no 1º dia.
// POST /api/precos/inicial  com  Authorization: Bearer <SITE_API_TOKEN>
// { "precos": [{ "codigo": "FM-EXT400LO900", "atacado_avista": 38.69, "cartao": 40.69, "parcelado_atacado": 42.9 }] }
import { NextResponse } from "next/server";
import { db, comoOperador } from "@/lib/db";
import { siteAutorizado, limparPreco, precosParaSite } from "@/lib/precosSite";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!siteAutorizado(req)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  let b: { precos?: { codigo?: string; atacado_avista?: unknown; cartao?: unknown; parcelado_atacado?: unknown }[] };
  try { b = await req.json(); } catch { return NextResponse.json({ erro: "JSON inválido" }, { status: 400 }); }
  const lista = Array.isArray(b.precos) ? b.precos.slice(0, 2000) : [];
  let gravados = 0;
  const semCadastro: string[] = [];
  await comoOperador("Site (carga inicial de preços)", async () => {
    for (const p of lista) {
      const codigo = String(p.codigo ?? "").trim();
      const av = limparPreco(p.atacado_avista), ca = limparPreco(p.cartao), pa = limparPreco(p.parcelado_atacado);
      if (!codigo || av == null || ca == null || pa == null) continue;
      const it = await db.item.findUnique({ where: { codigo } });
      if (!it) { semCadastro.push(codigo); continue; }
      if (it.precoRepAvista != null || it.precoRepCartao != null || it.precoRepParcelado != null) continue;
      await db.item.update({ where: { id: it.id }, data: { precoRepAvista: av, precoRepCartao: ca, precoRepParcelado: pa } });
      gravados++;
    }
  });
  return NextResponse.json({ gravados, sem_cadastro: semCadastro, precos: await precosParaSite() });
}
