// Download de material para representantes (arquivo guardado no banco como data URL).
import { db } from "@/lib/db";
import { repAtual } from "@/lib/repAuth";
import { usuarioAtual } from "@/lib/auth";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await repAtual()) && !(await usuarioAtual())) return new Response("Faça login.", { status: 401 });
  const m = await db.repMaterial.findUnique({ where: { id: Number((await params).id) || 0 } });
  if (!m) return new Response("Não encontrado.", { status: 404 });
  if (m.url) return Response.redirect(m.url, 302);
  const x = /^data:([^;]+);base64,(.*)$/s.exec(m.arquivo ?? "");
  if (!x) return new Response("Arquivo vazio.", { status: 404 });
  const nome = (m.nome || m.titulo).replace(/[^\w.\- ]+/g, "_");
  return new Response(Buffer.from(x[2], "base64"), { headers: { "Content-Type": x[1], "Content-Disposition": `attachment; filename="${nome}"`, "Cache-Control": "private, no-store" } });
}
