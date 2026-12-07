// Comprovante de pagamento de comissão: só o representante dono, ou um login do sistema com o módulo Representantes.
// Comprovante de outro representante responde "Não encontrado", para não revelar que existe.
import { db } from "@/lib/db";
import { repAtual } from "@/lib/repAuth";
import { usuarioAtual } from "@/lib/auth";
import { pode } from "@/lib/permissoes";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const [r, u] = [await repAtual(), await usuarioAtual()];
  if (!r && !u) return new Response("Faça login na Área do representante para ver o comprovante.", { status: 401 });
  const c = await db.repComprovante.findUnique({ where: { id: Number((await params).id) || 0 } });
  const liberado = c && ((r && c.representanteId === r.id) || (u && pode(u.permissoes, "representantes")));
  if (!c || !liberado) return new Response("Comprovante não encontrado.", { status: 404 });
  const baixar = new URL(req.url).searchParams.has("baixar");
  const nome = c.nome.replace(/[^\w.\- ]+/g, "_");
  return new Response(Buffer.from(c.dados), {
    headers: {
      "Content-Type": c.tipo,
      "Content-Disposition": `${baixar ? "attachment" : "inline"}; filename="${nome}"; filename*=UTF-8''${encodeURIComponent(c.nome)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // PDF precisa abrir no leitor do navegador (sandbox bloqueia); só a R.G.A envia e só foto/PDF passam
      ...(c.tipo.startsWith("image/") ? { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } : {}),
    },
  });
}
