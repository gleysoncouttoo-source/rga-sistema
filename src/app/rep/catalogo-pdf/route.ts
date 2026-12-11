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

export async function GET(req: Request) {
  const r = await repAtual();
  if (!r) return new Response("Entre na Área do representante para baixar o catálogo.", { status: 401, headers: { "content-type": "text/plain; charset=utf-8" } });
  // logo: do disco (no computador) ou do próprio endereço (na Vercel os arquivos de public/ ficam fora da função)
  const logo = (nome: string) => readFile(path.join(process.cwd(), "public/marca", nome)).then((b) => new Uint8Array(b))
    .catch(() => fetch(new URL(`/marca/${nome}`, req.url)).then(async (x) => (x.ok ? new Uint8Array(await x.arrayBuffer()) : null)).catch(() => null));
  const [cat, aj, logoClaro, logoEscuro] = await Promise.all([catalogoDoRep(r), lerAjustes(), logo("logo-claro.png"), logo("logo-escuro.png")]);
  const agora = new Date();
  const bytes = await gerarCatalogoPdf({
    produtos: cat, repNome: r.nome, geradoEm: agora, minimoTotal: r.minimoTotal ?? aj.minimoTotal,
    logoClaro, logoEscuro, carregarFoto: fotoParaPdf,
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
