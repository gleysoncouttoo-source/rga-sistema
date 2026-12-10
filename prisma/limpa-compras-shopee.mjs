// Pedidos da Shopee geravam uma compra por pedido (com quantidades de 1 unidade). Desde 10/12/2026 a compra é semanal
// (Compras → Próxima semana). Esta limpeza roda uma vez, só em produção: apaga as compras SUGERIDAS (ainda não aprovadas)
// ligadas a pedidos da Shopee, com os boletos previstos delas, e grava no Histórico.
export async function limparComprasShopee(prisma) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;
  const feito = await prisma.configuracao.findUnique({ where: { chave: "comprasShopeeLimpas" } });
  if (feito) return;
  const cs = await prisma.pedidoCompra.findMany({ where: { status: "sugerido", pedidoVenda: { origem: "shopee" } }, select: { id: true, pedidoVendaId: true } });
  for (const c of cs) {
    await prisma.contaPagar.deleteMany({ where: { pedidoCompraId: c.id, status: { not: "pago" } } });
    await prisma.pedidoCompraItem.deleteMany({ where: { pedidoCompraId: c.id } });
    await prisma.pedidoCompra.delete({ where: { id: c.id } });
  }
  if (cs.length) await prisma.auditoria.create({ data: { usuario: "Sistema", acao: "apagou compras por pedido da Shopee", detalhe: cs.map((c) => `#${c.id} (pedido #${c.pedidoVendaId})`).join(", ") + " — agora a compra é semanal" } });
  await prisma.pedidoVenda.updateMany({ where: { origem: "shopee", status: "aberto", situacao: { in: ["comprar", "urgente"] } }, data: { situacao: "produzir" } });
  await prisma.configuracao.create({ data: { chave: "comprasShopeeLimpas", valor: "2026-12-10" } });
  console.log(`Compras por pedido da Shopee apagadas: ${cs.length}.`);
}
