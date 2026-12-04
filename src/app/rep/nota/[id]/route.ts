// Download da nota fiscal do pedido: só o representante dono do pedido, ou um login do sistema com o módulo Representantes.
// Nota de outro representante responde "Não encontrado", para não revelar que existe.
import { db } from "@/lib/db";
import { repAtual } from "@/lib/repAuth";
import { usuarioAtual } from "@/lib/auth";
import { pode } from "@/lib/permissoes";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const [r, u] = [await repAtual(), await usuarioAtual()];
  if (!r && !u) return new Response("Faça login na Área do representante para baixar a nota.", { status: 401 });
  const n = await db.repPedidoNota.findUnique({ where: { id: Number((await params).id) || 0 }, include: { pedido: { select: { representanteId: true } } } });
  const liberado = n && ((r && n.pedido.representanteId === r.id) || (u && pode(u.permissoes, "representantes")));
  if (!n || !liberado) return new Response("Nota não encontrada.", { status: 404 });
  const nome = n.nome.replace(/[^\w.\- ]+/g, "_");
  return new Response(Buffer.from(n.dados), {
    headers: {
      "Content-Type": n.tipo === "pdf" ? "application/pdf" : "application/xml",
      "Content-Disposition": `attachment; filename="${nome}"; filename*=UTF-8''${encodeURIComponent(n.nome)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
