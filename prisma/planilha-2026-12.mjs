// Conferência pela planilha "Tabela Atualizada 11.2026" enviada em 02/12/2026 (peso de cada parte).
// Roda uma única vez (marca em Configuracao "planilhaPesosAplicada"), então não desfaz o que for alterado depois no sistema.
// - preço de cada matéria-prima e insumo (entra no histórico de preços quando muda)
// - peso de cada peça (kg de matéria-prima em 1 peça) e qual matéria-prima ela usa
// - quantidades dos 3 corpos, custo dos espelhos e maçanetas
// - parâmetros da planilha para a aba Custos enquanto não houver medição: mão de obra 30% e energia + frete 30% (20% + 10%)
// - preço de venda NÃO muda.
import { MP, PECAS, INSUMOS, CORPOS, ESPELHOS, MACANETAS } from "./fechaduras.mjs";

const VERSAO = "2026-12-02";
const QUEM = "Planilha Tabela Atualizada 11.2026 (pesos)";
const br = (n) => (n == null ? null : String(n).replace(".", ","));

export async function aplicarPlanilha2026_12(prisma) {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return;
  const feito = await prisma.configuracao.findUnique({ where: { chave: "planilhaPesosAplicada" } });
  if (feito?.valor === VERSAO) return;
  const log = [];
  const alt = (it, campo, antes, depois) => log.push({ usuario: QUEM, acao: "alterou", tabela: "Item", registroId: String(it.id), registro: it.nome, campo, antes: br(antes), depois: br(depois) });
  const dia = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const hoje = new Date(`${dia}T12:00:00Z`);
  const porCodigo = (c) => prisma.item.findUnique({ where: { codigo: c } });

  // preços de compra
  const precos = [...MP.map(([c, , , p]) => [c, p]), ...INSUMOS.map(([c, , p]) => [c, p])];
  for (const [codigo, preco] of precos) {
    const it = await porCodigo(codigo);
    if (!it || it.precoCompra === preco) continue;
    await prisma.item.update({ where: { id: it.id }, data: { precoCompra: preco } });
    alt(it, "precoCompra", it.precoCompra, preco);
    await prisma.precoHistorico.create({ data: { itemId: it.id, fornecedorId: it.fornecedorId, preco, data: hoje, origem: "planilha", usuario: QUEM } });
  }
  // custo informado de espelhos e maçanetas (ainda sem matéria-prima cadastrada)
  const informados = [...Object.entries(ESPELHOS).map(([k, v]) => [`ESP-${k}`, v]), ...Object.entries(MACANETAS).flatMap(([a, m]) => Object.entries(m).map(([mod, v]) => [`MAC-${mod}${a}`, v]))];
  for (const [codigo, custo] of informados) {
    const it = await prisma.item.findUnique({ where: { codigo }, include: { _count: { select: { componentes: true } } } });
    if (!it || it._count.componentes || it.precoCompra === custo) continue;
    await prisma.item.update({ where: { id: it.id }, data: { precoCompra: custo } });
    alt(it, "precoCompra", it.precoCompra, custo);
  }

  // peso de cada peça = quantidade (kg) da matéria-prima na estrutura da peça
  const mps = new Map();
  for (const [c] of MP) { const m = await porCodigo(c); if (m) mps.set(c, m); }
  const idsMp = [...mps.values()].map((m) => m.id);
  for (const [codigo, , mpCod, kg] of PECAS) {
    const peca = await porCodigo(codigo);
    const mp = mps.get(mpCod);
    if (!peca || !mp) continue;
    // matéria-prima errada (outro aço/zamac) sai da peça
    const outras = await prisma.componente.findMany({ where: { paiId: peca.id, filhoId: { in: idsMp.filter((i) => i !== mp.id) } }, include: { filho: true } });
    for (const o of outras) { await prisma.componente.delete({ where: { id: o.id } }); alt(peca, `componente ${o.filho.nome}`, o.quantidade, null); }
    const atual = await prisma.componente.findUnique({ where: { paiId_filhoId: { paiId: peca.id, filhoId: mp.id } } });
    if (!atual) { await prisma.componente.create({ data: { paiId: peca.id, filhoId: mp.id, quantidade: kg } }); alt(peca, `peso (kg de ${mp.nome})`, null, kg); }
    else if (Math.abs(atual.quantidade - kg) > 1e-9) { await prisma.componente.update({ where: { id: atual.id }, data: { quantidade: kg } }); alt(peca, `peso (kg de ${mp.nome})`, atual.quantidade, kg); }
  }

  // quantidades de cada parte nos 3 corpos
  for (const [codigo, , comps] of CORPOS) {
    const pai = await porCodigo(codigo);
    if (!pai) continue;
    for (const [c, q] of comps) {
      const filho = await porCodigo(c);
      if (!filho) continue;
      const atual = await prisma.componente.findUnique({ where: { paiId_filhoId: { paiId: pai.id, filhoId: filho.id } } });
      if (!atual) { await prisma.componente.create({ data: { paiId: pai.id, filhoId: filho.id, quantidade: q } }); alt(pai, `componente ${filho.nome}`, null, q); }
      else if (atual.quantidade !== q) { await prisma.componente.update({ where: { id: atual.id }, data: { quantidade: q } }); alt(pai, `componente ${filho.nome}`, atual.quantidade, q); }
    }
  }

  // percentuais da planilha (só se ainda não foram escolhidos no sistema)
  for (const [chave, valor] of [["custoExtraPct", "30"], ["moPctPlanilha", "30"]]) {
    const c = await prisma.configuracao.findUnique({ where: { chave } });
    if (!c || (chave === "custoExtraPct" && Number(c.valor) === 0)) {
      await prisma.configuracao.upsert({ where: { chave }, update: { valor }, create: { chave, valor } });
      log.push({ usuario: QUEM, acao: "alterou", tabela: "Configuracao", registroId: chave, registro: chave, campo: "valor", antes: c?.valor ?? null, depois: valor });
    }
  }

  if (log.length) await prisma.alteracao.createMany({ data: log });
  await prisma.configuracao.upsert({ where: { chave: "planilhaPesosAplicada" }, update: { valor: VERSAO }, create: { chave: "planilhaPesosAplicada", valor: VERSAO } });
  console.log(`Planilha pesos ${VERSAO}: ${log.length} alterações.`);
}
