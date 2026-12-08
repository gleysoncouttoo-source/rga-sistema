// DANFE (PDF) ou XML de uma NF-e emitida pelo sistema, buscado na emissora.
import { db } from "@/lib/db";
import { exigir } from "@/lib/auth";
import { baixarArquivo } from "@/lib/nfe";

export async function GET(_: Request, { params }: { params: Promise<{ id: string; tipo: string }> }) {
  await exigir("representantes");
  const { id, tipo } = await params;
  if (tipo !== "pdf" && tipo !== "xml") return new Response("Arquivo inválido", { status: 404 });
  const n = await db.notaFiscal.findUnique({ where: { id: Number(id) || 0 } });
  if (!n || (n.status !== "autorizado" && n.status !== "cancelado")) return new Response("Nota não encontrada", { status: 404 });
  const dados = await baixarArquivo(n, tipo);
  if (!dados) return new Response("A emissora não entregou o arquivo agora. Tente de novo em instantes.", { status: 502 });
  const nome = `NF-${n.numero || n.id}${n.ambiente !== "producao" ? "-TESTE" : ""}.${tipo}`;
  return new Response(Buffer.from(dados), { headers: {
    "Content-Type": tipo === "pdf" ? "application/pdf" : "application/xml",
    "Content-Disposition": `${tipo === "pdf" ? "inline" : "attachment"}; filename="${nome}"`,
    "Cache-Control": "private, no-store",
  } });
}
