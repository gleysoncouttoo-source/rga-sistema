import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { exigirRep, comoRep } from "@/lib/repAuth";
import { catalogoDoRep, criarPedidoRep, lerAjustes, textoCondicoes, type ItemPedido } from "@/lib/rep";
import { avisar } from "@/lib/notificacoes";
import { brl } from "@/lib/formato";
import RepPedidoForm from "@/components/rep/RepPedidoForm";

export const dynamic = "force-dynamic";

async function enviar(_: { erro?: string } | null, form: FormData): Promise<{ erro?: string } | null> {
  "use server";
  const r = await exigirRep();
  let itens: ItemPedido[] = [];
  try { itens = (JSON.parse(String(form.get("itens") || "[]")) as { p: string; k: string; q: number }[]).map((i) => ({ produtoId: String(i.p), key: String(i.k ?? ""), quantidade: Number(i.q) })); } catch { return { erro: "Pedido inválido. Atualize a página." }; }
  const cid = Number(form.get("clienteId") || 0);
  const res = await comoRep(r, () => criarPedidoRep(r.id, {
    itens, condicao: String(form.get("condicao") || ""), clienteId: cid || null,
    clienteNome: String(form.get("clienteNome") || ""), clienteDocumento: String(form.get("clienteDocumento") || ""),
    clienteCidade: String(form.get("clienteCidade") || ""), clienteContato: String(form.get("clienteContato") || ""), observacoes: String(form.get("observacoes") || ""),
  }));
  if ("erro" in res) return { erro: res.erro };
  const p = await db.repPedido.findUnique({ where: { numero: res.numero } });
  if (p) await avisar("rep-pedido", { titulo: `Pedido de representante #${p.numero}`, texto: `${r.nome} · ${p.clienteNome}: ${p.pecas} peças · ${brl(p.total)}`, link: `/representantes/pedidos/${p.numero}`, tag: `rep-ped-${p.numero}` });
  redirect(`/rep/pedidos/${res.numero}?novo=1`);
}

export default async function PedidoRep() {
  const r = await exigirRep();
  const [cat, aj, clientes] = await Promise.all([
    catalogoDoRep(r), lerAjustes(),
    db.repCliente.findMany({ where: { representanteId: r.id }, orderBy: { nome: "asc" }, select: { id: true, nome: true, documento: true, cidade: true, contato: true } }),
  ]);
  const cond = textoCondicoes(aj.condicoes, r);
  return (
    <>
      <h1>Pedido</h1>
      <RepPedidoForm acao={enviar} produtos={cat} clientes={clientes} minimoTotal={r.minimoTotal ?? aj.minimoTotal} />
      {cond && <details className="card" style={{ marginTop: 16 }}><summary><b>Condições comerciais</b></summary><p style={{ whiteSpace: "pre-wrap" }}>{cond}</p></details>}
    </>
  );
}
