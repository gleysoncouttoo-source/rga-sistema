// Traz os dados da área antiga do site. POST com Authorization: Bearer <SITE_API_TOKEN> (ou login do sistema com Representantes → editar).
// Corpo opcional: o JSON do exportar.php (se a Vercel não alcançar o site, dá para mandar o arquivo direto).
import { NextResponse } from "next/server";
import { siteAutorizado } from "@/lib/precosSite";
import { usuarioAtual } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { buscarDoSite, importarDoSite } from "@/lib/repImportar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  let quem = "Site";
  if (!siteAutorizado(req)) {
    const u = await usuarioAtual();
    if (!u || !pode(u.permissoes, "representantes", "editar")) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
    quem = u.nome;
  }
  try {
    const txt = await req.text();
    const dados = txt.trim().startsWith("{") ? JSON.parse(txt) : await buscarDoSite();
    const r = await importarDoSite(dados, quem);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: (e as Error).message }, { status: 500 });
  }
}
