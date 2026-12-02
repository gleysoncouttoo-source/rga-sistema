import "server-only";
import { db } from "./db";
import { auditar } from "./auth";
import { criarPedidoVenda, cancelarPedido, entregarPedido } from "./planejamento";
import { comissaoPara, nomeStatus, type StatusPedido } from "./rep";

/** Lança o pedido do representante em Vendas (reserva estoque, produção e compras). Só os itens com produto do sistema entram. */
export async function lancarEmVendas(pedidoId: number, usuario: string): Promise<{ vendaId: number | null; fora: string[] }> {
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: pedidoId }, include: { itens: true, representante: true } });
  if (p.pedidoVendaId) return { vendaId: p.pedidoVendaId, fora: [] };
  const codigos = [...new Set(p.itens.map((i) => i.codigo.toUpperCase()).filter(Boolean))];
  const cad = await db.item.findMany({ where: { codigo: { in: codigos, mode: "insensitive" }, tipo: "produto" }, select: { id: true, codigo: true, precoVenda: true } });
  const porCod = new Map(cad.map((c) => [c.codigo!.toUpperCase(), c]));
  const fora: string[] = [];
  const itens: { itemId: number; quantidade: number; precoUnitario: number | null }[] = [];
  for (const i of p.itens) {
    const it = porCod.get(i.codigo.toUpperCase());
    if (!it) { fora.push(`${i.produtoNome}${i.codigo ? ` (${i.codigo})` : ""}`); continue; }
    const ja = itens.find((x) => x.itemId === it.id);
    if (ja) ja.quantidade += i.quantidade; else itens.push({ itemId: it.id, quantidade: i.quantidade, precoUnitario: i.precoUnit ?? it.precoVenda });
  }
  if (!itens.length) return { vendaId: null, fora };
  const vendaId = await criarPedidoVenda({
    cliente: `${p.clienteNome} · rep. ${p.representante.nome}`, numero: `REP-${p.numero}`, origem: "representante",
    dataEntrega: p.previsaoEntrega ?? undefined,
    observacao: [p.observacoes, fora.length ? `Fora do estoque do sistema: ${fora.join(", ")}` : ""].filter(Boolean).join(" · ") || undefined,
    itens,
  }, usuario);
  await db.repPedido.update({ where: { id: pedidoId }, data: { pedidoVendaId: vendaId } });
  return { vendaId, fora };
}

/** Muda a situação do pedido, guarda no histórico do pedido e acerta a comissão e a venda ligada. */
export async function mudarStatus(pedidoId: number, status: StatusPedido, usuario: string, extra: { nota?: string; resposta?: string | null; lancarVenda?: boolean } = {}) {
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: pedidoId } });
  const avisos: string[] = [];
  const mudou = p.status !== status;
  await db.repPedido.update({
    where: { id: pedidoId },
    data: { status, comissaoStatus: comissaoPara(status, p.comissaoStatus), ...(extra.resposta !== undefined ? { resposta: extra.resposta } : {}) },
  });
  if (mudou || extra.nota) await db.repPedidoEvento.create({ data: { pedidoId, status, nota: extra.nota || null, por: usuario } });
  if (mudou) await auditar(usuario, "mudou pedido de representante", `#${p.numero}: ${nomeStatus(p.status)} → ${nomeStatus(status)}`);
  // venda ligada no sistema
  const aprovadoOuDepois = ["aprovado", "em_producao", "faturado", "enviado", "entregue"].includes(status);
  if (aprovadoOuDepois && extra.lancarVenda && !p.pedidoVendaId) {
    const r = await lancarEmVendas(pedidoId, usuario);
    if (r.vendaId) avisos.push(`Lançado em Vendas como venda #${r.vendaId}.`);
    if (r.fora.length) avisos.push(`Ficaram fora da venda (não são produtos do sistema): ${r.fora.join(", ")}.`);
  }
  const atual = await db.repPedido.findUniqueOrThrow({ where: { id: pedidoId } });
  if (atual.pedidoVendaId) {
    const v = await db.pedidoVenda.findUnique({ where: { id: atual.pedidoVendaId } });
    if (v && v.status === "aberto" && status === "cancelado") { await cancelarPedido(v.id, usuario); avisos.push(`Venda #${v.id} cancelada (reservas liberadas).`); }
    if (v && v.status === "aberto" && (status === "enviado" || status === "entregue")) { await entregarPedido(v.id, usuario); avisos.push(`Venda #${v.id} entregue (saiu do estoque).`); }
  }
  return avisos;
}
