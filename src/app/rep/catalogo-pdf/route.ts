// GET /rep/catalogo-pdf — baixa o catálogo virtual em PDF com os preços do representante logado.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { repAtual } from "@/lib/repAuth";
import { catalogoDoRep, lerAjustes } from "@/lib/rep";
import { gerarCatalogoPdf } from "@/lib/catalogoPdf";
import { fotoParaPdf } from "@/lib/catalogoFotos";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const r = await repAtual();
  if (!r) return new Response("Entre na Área do representante para baixar o catálogo.", { status: 401, headers: { "content-type": "text/plain; charset=utf-8" } });
  const [cat, aj, logo] = await Promise.all([
    catalogoDoRep(r),
    lerAjustes(),
    readFile(path.join(process.cwd(), "public/marca/logo-claro.png")).catch(() => null),
  ]);
  const agora = new Date();
  const bytes = await gerarCatalogoPdf({
    produtos: cat, repNome: r.nome, geradoEm: agora, minimoTotal: r.minimoTotal ?? aj.minimoTotal,
    logo: logo ? new Uint8Array(logo) : null, carregarFoto: fotoParaPdf,
  });
  // fica no registro de atividades quem gerou e quando
  await db.auditoria.create({ data: { usuario: `${r.nome} (representante)`, acao: "gerou o catálogo em PDF", detalhe: `${cat.length} produtos` } }).catch(() => {});
  const dia = agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="catalogo-rga-${dia}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
