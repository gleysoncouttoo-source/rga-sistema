// Abre o arquivo de um recibo de pagamento (só para quem vê salários e tem a aba Recibos liberada).
import { usuarioAtual } from "@/lib/auth";
import { abaLiberada, pode } from "@/lib/permissoes";
import { db } from "@/lib/db";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await usuarioAtual();
  if (!u || !pode(u.permissoes, "funcionarios", "ver_salario") || !abaLiberada(u.liberadas, "recibos")) return new Response("Sem permissão", { status: 403 });
  const { id } = await params;
  const r = await db.reciboPagamento.findUnique({ where: { id: Number(id) || 0 } });
  if (!r) return new Response("Não encontrado", { status: 404 });
  return new Response(Buffer.from(r.dados), {
    headers: {
      "Content-Type": r.mime,
      "Content-Disposition": `inline; filename="${encodeURIComponent(r.nome)}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
