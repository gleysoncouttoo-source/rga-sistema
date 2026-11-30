// Preço de venda das 48 fechaduras pela coluna "Valor de Venda" da planilha "Tabela Atualizada 11.2026"
// (arquivo enviado em 30/11/2026; escolha do gleyson no mesmo dia). Roda uma única vez, só na publicação de verdade,
// e grava cada troca no Histórico. Depois disso, qualquer preço mudado no sistema fica como estiver.
const VERSAO = "2026-11-30";
const QUEM = "Planilha 11.2026 (Valor de Venda)";

const PRECOS = {
  "FM-EXT400LO900": 46.4,
  "FM-EXT400LO902": 49.53,
  "FM-EXT400LO904": 48.17,
  "FM-EXT400LO905": 53.23,
  "FM-EXT403LO900": 46.63,
  "FM-EXT403LO902": 49.76,
  "FM-EXT403LO904": 48.4,
  "FM-EXT403LO905": 53.46,
  "FM-INT400LO900": 35.54,
  "FM-INT400LO902": 38.67,
  "FM-INT400LO904": 37.31,
  "FM-INT400LO905": 42.37,
  "FM-INT403LO900": 35.77,
  "FM-INT403LO902": 38.9,
  "FM-INT403LO904": 37.54,
  "FM-INT403LO905": 42.59,
  "FM-WC400LO900": 35.29,
  "FM-WC400LO902": 38.42,
  "FM-WC400LO904": 37.06,
  "FM-WC400LO905": 42.12,
  "FM-WC403LO900": 35.52,
  "FM-WC403LO902": 38.65,
  "FM-WC403LO904": 37.29,
  "FM-WC403LO905": 42.34,
  "FM-EXT400PT900": 45.16,
  "FM-EXT400PT902": 48.29,
  "FM-EXT400PT904": 46.92,
  "FM-EXT400PT905": 51.42,
  "FM-EXT403PT900": 45.72,
  "FM-EXT403PT902": 48.85,
  "FM-EXT403PT904": 47.49,
  "FM-EXT403PT905": 51.98,
  "FM-INT400PT900": 34.29,
  "FM-INT400PT902": 37.42,
  "FM-INT400PT904": 36.06,
  "FM-INT400PT905": 40.55,
  "FM-INT403PT900": 34.86,
  "FM-INT403PT902": 37.99,
  "FM-INT403PT904": 36.63,
  "FM-INT403PT905": 41.12,
  "FM-WC400PT900": 34.04,
  "FM-WC400PT902": 37.17,
  "FM-WC400PT904": 35.81,
  "FM-WC400PT905": 40.3,
  "FM-WC403PT900": 34.61,
  "FM-WC403PT902": 37.74,
  "FM-WC403PT904": 36.38,
  "FM-WC403PT905": 40.87,
};

const br = (n) => (n == null ? null : String(n).replace(".", ","));

export async function aplicarPrecosVenda2026_11(prisma) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;
  const feito = await prisma.configuracao.findUnique({ where: { chave: "precoVendaPlanilhaAplicado" } });
  if (feito?.valor === VERSAO) return;
  const log = [];
  for (const [codigo, preco] of Object.entries(PRECOS)) {
    const it = await prisma.item.findUnique({ where: { codigo } });
    if (!it || it.precoVenda === preco) continue;
    await prisma.item.update({ where: { id: it.id }, data: { precoVenda: preco } });
    log.push({ usuario: QUEM, acao: "alterou", tabela: "Item", registroId: String(it.id), registro: it.nome, campo: "precoVenda", antes: br(it.precoVenda), depois: br(preco) });
  }
  if (log.length) await prisma.alteracao.createMany({ data: log });
  await prisma.configuracao.upsert({ where: { chave: "precoVendaPlanilhaAplicado" }, update: { valor: VERSAO }, create: { chave: "precoVendaPlanilhaAplicado", valor: VERSAO } });
  console.log(`Preço de venda pela planilha: ${log.length} alterações.`);
}
