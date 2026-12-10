// Previsão de compras pela venda da semana passada (domingo a sábado, todos os canais).
// Supõe que a próxima semana vende igual: desce na estrutura de cada fechadura vendida,
// usa o que já tem em estoque (pronto, conjuntos, peças, matéria-prima) e mostra o que falta comprar.
import "server-only";
import { db } from "@/lib/db";
import { saldos } from "@/lib/planejamento";

const BR = 3 * 3600_000;
/** Domingo 00:00 (Brasília) da semana passada e desta semana. */
export function semanaPassada(agora = Date.now()) {
  const hojeBR = Math.floor((agora - BR) / 86400_000) * 86400_000 + BR;
  const dow = new Date(hojeBR - BR).getUTCDay();
  const esta = hojeBR - dow * 86400_000;
  return { de: new Date(esta - 7 * 86400_000), ate: new Date(esta) };
}

export type Vendido = { itemId: number; codigo: string; nome: string; foto: string | null; total: number; shopee: number };
export type Produzir = { itemId: number; codigo: string; nome: string; foto: string | null; vendido: number; disponivel: number; emLote: number; produzir: number };
export type Falta = { itemId: number; nome: string; unidade: string; precisa: number; disponivel: number; aCaminho: number; comprar: number; fornecedor: string | null; preco: number | null };

const arred = (n: number) => Math.round(n * 1000) / 1000;

export async function previsaoSemana() {
  const { de, ate } = semanaPassada();
  const [itensVenda, lista, sal, lotes] = await Promise.all([
    db.pedidoVendaItem.findMany({
      where: { pedidoVenda: { status: { not: "cancelado" }, dataPedido: { gte: de, lt: ate } } },
      select: { itemId: true, quantidade: true, pedidoVenda: { select: { origem: true } } },
    }),
    db.item.findMany({ select: { id: true, codigo: true, nome: true, foto: true, origem: true, unidade: true, precoCompra: true, fornecedor: { select: { nome: true } }, componentes: { select: { filhoId: true, quantidade: true } } } }),
    saldos(),
    db.lote.groupBy({ by: ["itemId"], where: { status: "aberto" }, _sum: { planejado: true } }),
  ]);
  const emLote = new Map(lotes.map((l) => [l.itemId, l._sum.planejado ?? 0]));
  const itens = new Map(lista.map((i) => [i.id, i]));

  const vend = new Map<number, Vendido>();
  for (const v of itensVenda) {
    const it = itens.get(v.itemId);
    if (!it) continue;
    const x = vend.get(v.itemId) ?? { itemId: it.id, codigo: it.codigo ?? it.nome, nome: it.nome, foto: it.foto, total: 0, shopee: 0 };
    x.total += v.quantidade;
    if (v.pedidoVenda.origem === "shopee") x.shopee += v.quantidade;
    vend.set(v.itemId, x);
  }
  const vendidos = [...vend.values()].sort((a, b) => b.total - a.total);

  // estoque livre de cada item (físico - reservado para pedidos em aberto); cada nível usa o que tem antes de descer
  const livre = new Map([...sal].map(([id, s]) => [id, Math.max(0, s.disponivel)]));
  const precisaComprar = new Map<number, number>();
  const explodir = (id: number, q: number, nivel: number) => {
    const it = itens.get(id);
    if (!it || q <= 0 || nivel > 10) return;
    if (it.origem !== "fabricado") { precisaComprar.set(id, arred((precisaComprar.get(id) ?? 0) + q)); return; }
    const usa = Math.min(livre.get(id) ?? 0, q);
    livre.set(id, (livre.get(id) ?? 0) - usa);
    const falta = arred(q - usa);
    for (const c of it.componentes) explodir(c.filhoId, arred(falta * c.quantidade), nivel + 1);
  };
  for (const v of vendidos) explodir(v.itemId, v.total, 0);

  // ordens de produção da semana: fechadura vendida - pronta livre - o que já está em lote aberto
  const produzir: Produzir[] = vendidos.map((v) => {
    const disponivel = Math.max(0, sal.get(v.itemId)?.disponivel ?? 0), lote = emLote.get(v.itemId) ?? 0;
    return { itemId: v.itemId, codigo: v.codigo, nome: v.nome, foto: v.foto, vendido: v.total, disponivel, emLote: lote, produzir: Math.max(0, Math.ceil(v.total - disponivel - lote)) };
  });

  const faltas: Falta[] = [];
  for (const [id, precisa] of precisaComprar) {
    const it = itens.get(id)!;
    const s = sal.get(id);
    const disponivel = Math.max(0, s?.disponivel ?? 0), aCaminho = s?.aCaminho ?? 0;
    faltas.push({ itemId: id, nome: it.nome, unidade: it.unidade, precisa, disponivel, aCaminho, comprar: arred(Math.max(0, precisa - disponivel - aCaminho)), fornecedor: it.fornecedor?.nome ?? null, preco: it.precoCompra });
  }
  faltas.sort((a, b) => b.comprar * (b.preco ?? 0) - a.comprar * (a.preco ?? 0) || b.comprar - a.comprar);
  return { de, ate, vendidos, faltas, produzir };
}
