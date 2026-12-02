// Representantes: catálogo com preços, pedidos, status e comissões.
// Antes ficava na Área do representante do site (PHP/MySQL na Hostinger); agora tudo mora aqui.
import "server-only";
import { randomInt } from "node:crypto";
import { db } from "./db";

export const CONDICOES = [
  ["atacado_avista", "Atacado à vista"],
  ["cartao", "Cartão de crédito"],
  ["parcelado_atacado", "Parcelado atacado"],
] as const;
export type Condicao = (typeof CONDICOES)[number][0];
export const nomeCondicao = (c: string | null | undefined) => CONDICOES.find((x) => x[0] === c)?.[1] ?? "";

// Situação do pedido, na ordem em que acontece
export const STATUS_PEDIDO = [
  ["recebido", "Recebido", "O pedido chegou na R.G.A."],
  ["em_analise", "Em análise", "A R.G.A está conferindo preço, estoque e crédito."],
  ["aprovado", "Aprovado", "Pedido aceito."],
  ["em_producao", "Em produção", "Os produtos estão sendo fabricados ou separados."],
  ["faturado", "Faturado", "Nota fiscal emitida."],
  ["enviado", "Enviado", "Saiu da fábrica."],
  ["entregue", "Entregue", "O cliente recebeu."],
  ["cancelado", "Cancelado", "O pedido não vai seguir."],
] as const;
export type StatusPedido = (typeof STATUS_PEDIDO)[number][0];
export const nomeStatus = (s: string) => STATUS_PEDIDO.find((x) => x[0] === s)?.[1] ?? s;
export const statusValido = (s: string): s is StatusPedido => STATUS_PEDIDO.some((x) => x[0] === s);
export const classeStatus = (s: string) => (s === "cancelado" ? "erro" : s === "entregue" || s === "enviado" || s === "faturado" ? "ok" : s === "recebido" ? "alerta" : "");

export const STATUS_COMISSAO: Record<string, string> = { prevista: "Prevista", a_pagar: "A pagar", paga: "Paga", cancelada: "Cancelada" };
export const STATUS_CONTA: Record<string, string> = { pendente: "Aguardando aprovação", ativo: "Ativo", bloqueado: "Bloqueado", recusado: "Recusado" };
export const TIPOS: Record<string, string> = { rep: "Representante", cliente: "Cliente" };
export const CATEGORIAS: Record<string, string> = { fechaduras: "Fechaduras", macanetas: "Maçanetas", acessorios: "Acessórios" };
export const USOS: Record<string, string> = { externa: "Porta externa", quarto: "Porta interna", banheiro: "Banheiro", sobrepor: "Sobrepor" };

// ───────── Ajustes (tabela Configuracao) ─────────
const AJUSTES = { repComissaoPadrao: "5", repMinimoTotal: "96", repCondicoes: "", repWhatsapp: "5522992797264" };
export type Ajustes = { comissaoPadrao: number; minimoTotal: number; condicoes: string; whatsapp: string };
export async function lerAjustes(): Promise<Ajustes> {
  const rows = await db.configuracao.findMany({ where: { chave: { in: Object.keys(AJUSTES) } } });
  const m: Record<string, string> = { ...AJUSTES, ...Object.fromEntries(rows.map((r) => [r.chave, r.valor])) };
  return { comissaoPadrao: Number(m.repComissaoPadrao) || 0, minimoTotal: Math.max(0, Math.round(Number(m.repMinimoTotal) || 0)), condicoes: m.repCondicoes, whatsapp: m.repWhatsapp };
}
export async function salvarAjuste(chave: keyof typeof AJUSTES, valor: string) {
  await db.configuracao.upsert({ where: { chave }, update: { valor }, create: { chave, valor } });
}

// ───────── Catálogo ─────────
export type Precos = { atacado_avista: number; cartao: number; parcelado_atacado: number };
export type Linha = {
  key: string; // o que identifica a opção no pedido (código ou nome da variação)
  chave: string; // linha de preço: código, ou "id|" do produto sem código
  variacao: string; // nome da variação ("" se o produto não tem)
  codigo: string;
  precos: Precos | null;
  doSistema: boolean; // preço vem do cadastro do produto no sistema
  prazo: string;
  minimo: number | null;
  sku: string;
  foto: string | null;
};
export type ProdutoCat = { id: string; nome: string; categoria: string; uso: string | null; acabamento: string | null; descricao: string | null; codigo: string | null; fotos: string[]; linhas: Linha[]; origem: string; oculto: boolean; ordem: number };

type Variacao = { nome?: string; codigo?: string; foto?: string };
export const lerJson = <T,>(s: string | null | undefined, padrao: T): T => { try { const v = JSON.parse(s || ""); return (v ?? padrao) as T; } catch { return padrao; } };

const r2 = (n: number) => Math.round(n * 100) / 100;
export function comDesconto(p: Precos | null, desc: number | null | undefined): Precos | null {
  if (!p || !desc) return p;
  const f = (v: number) => r2(v * (1 - desc / 100));
  return { atacado_avista: f(p.atacado_avista), cartao: f(p.cartao), parcelado_atacado: f(p.parcelado_atacado) };
}

/** Catálogo inteiro (com escondidos marcados), já com os preços de tabela de cada linha. */
export async function catalogoCompleto(): Promise<ProdutoCat[]> {
  const [prods, precos, itens] = await Promise.all([
    db.repProduto.findMany({ orderBy: [{ ordem: "asc" }, { criadoEm: "asc" }] }),
    db.repPreco.findMany(),
    db.item.findMany({ where: { tipo: "produto", codigo: { not: null } }, select: { codigo: true, foto: true, precoRepAvista: true, precoRepCartao: true, precoRepParcelado: true } }),
  ]);
  const pm = new Map(precos.map((p) => [p.chave, p]));
  const im = new Map(itens.map((i) => [i.codigo!.toUpperCase(), i]));
  const linha = (p: (typeof prods)[number], v: Variacao | null): Linha => {
    const codigo = (v?.codigo || (v ? "" : p.codigo) || "").trim();
    const chave = codigo || `${p.id}|`;
    const r = pm.get(chave) ?? (v && !v.codigo ? pm.get(`${p.id}|`) : undefined);
    const it = codigo ? im.get(codigo.toUpperCase()) : undefined;
    let precos: Precos | null = null; let doSistema = false;
    if (it && it.precoRepAvista != null && it.precoRepCartao != null && it.precoRepParcelado != null) {
      precos = { atacado_avista: it.precoRepAvista, cartao: it.precoRepCartao, parcelado_atacado: it.precoRepParcelado }; doSistema = true;
    } else if (r && r.avista != null && r.cartao != null && r.parcelado != null) {
      precos = { atacado_avista: r.avista, cartao: r.cartao, parcelado_atacado: r.parcelado };
    }
    return { key: v ? (v.codigo || v.nome || "") : "", chave, variacao: v?.nome ?? "", codigo, precos, doSistema, prazo: r?.prazo ?? "", minimo: r?.minimo ?? null, sku: r?.sku ?? "", foto: v?.foto ?? null };
  };
  return prods.map((p) => {
    const vs = lerJson<Variacao[]>(p.variacoes, []).filter((v) => v && (v.nome || v.codigo));
    const todas = vs.length ? vs.map((v) => linha(p, v)) : [linha(p, null)];
    const linhas = todas.filter((l) => !(l.codigo && pm.get(l.codigo)?.oculto));
    const fotos = lerJson<string[]>(p.fotos, []);
    const fmOculto = !vs.length && !!p.codigo && !!pm.get(p.codigo)?.oculto;
    return { id: p.id, nome: p.nome, categoria: p.categoria, uso: p.uso, acabamento: p.acabamento, descricao: p.descricao, codigo: p.codigo, fotos: fotos.length ? fotos : im.get((p.codigo ?? "").toUpperCase())?.foto ? [im.get(p.codigo!.toUpperCase())!.foto!] : [], linhas: linhas.length ? linhas : todas, origem: p.origem, oculto: p.oculto || fmOculto || (vs.length > 0 && !linhas.length), ordem: p.ordem };
  });
}

/** O que o representante vê: sem escondidos, com o desconto dele e o prazo/mínimo próprios. */
export async function catalogoDoRep(rep: { descontoPct: number | null; prazoEntrega: string | null; minimoItem: number | null }) {
  const todos = await catalogoCompleto();
  return todos.filter((p) => !p.oculto).map((p) => ({
    ...p,
    linhas: p.linhas.map((l) => ({ ...l, precos: comDesconto(l.precos, rep.descontoPct), prazo: rep.prazoEntrega || l.prazo, minimo: rep.minimoItem ?? l.minimo, doSistema: false, sku: "" })),
  }));
}

export function textoCondicoes(geral: string, rep: { condModo: string; condTexto: string | null }) {
  const t = rep.condTexto ?? "";
  if (rep.condModo === "proprio") return t;
  if (rep.condModo === "adicional") return [geral, t].filter(Boolean).join("\n\n");
  return geral;
}

// ───────── Pedidos ─────────
export function comissaoPara(status: string, atual: string) {
  if (atual === "paga") return "paga";
  if (status === "cancelado") return "cancelada";
  if (status === "faturado" || status === "enviado" || status === "entregue") return "a_pagar";
  return "prevista";
}

export type ItemPedido = { produtoId: string; key: string; quantidade: number };

/** Cria o pedido feito pelo representante, conferindo produto, preço, mínimos e condição. Devolve o número ou o erro. */
export async function criarPedidoRep(repId: number, d: { itens: ItemPedido[]; condicao: string; clienteId?: number | null; clienteNome: string; clienteDocumento?: string; clienteCidade?: string; clienteContato?: string; observacoes?: string }): Promise<{ numero: number } | { erro: string }> {
  const rep = await db.representante.findUnique({ where: { id: repId } });
  if (!rep || rep.status !== "ativo") return { erro: "Acesso não liberado." };
  const itens = d.itens.filter((i) => i && Number.isInteger(i.quantidade) && i.quantidade > 0);
  if (!itens.length) return { erro: "Adicione pelo menos um produto ao pedido." };
  if (itens.length > 200) return { erro: "Pedido grande demais. Divida em mais de um pedido." };
  if (itens.some((i) => i.quantidade > 999999)) return { erro: "Quantidade inválida no pedido." };
  if (!CONDICOES.some((c) => c[0] === d.condicao)) return { erro: "Escolha a condição de pagamento." };
  const cond = d.condicao as Condicao;
  const [cat, aj] = await Promise.all([catalogoDoRep(rep), lerAjustes()]);
  const porId = new Map(cat.map((p) => [p.id, p]));
  const linhas: { produtoId: string; produtoNome: string; codigo: string; variacao: string; quantidade: number; precoUnit: number | null }[] = [];
  for (const i of itens) {
    const p = porId.get(i.produtoId);
    const l = p?.linhas.find((x) => x.key === (i.key ?? "")) ?? p?.linhas.find((x) => !!i.key && (x.codigo === i.key || x.variacao === i.key)) ?? (p && p.linhas.length === 1 ? p.linhas[0] : undefined);
    if (!p || !l) return { erro: "Um produto do pedido não está mais disponível. Atualize a página e confira o pedido." };
    if (l.minimo && i.quantidade < l.minimo) return { erro: `A quantidade mínima de ${p.nome}${l.variacao ? ` (${l.variacao})` : ""} é ${l.minimo}.` };
    linhas.push({ produtoId: p.id, produtoNome: p.nome, codigo: l.codigo, variacao: l.variacao, quantidade: i.quantidade, precoUnit: l.precos ? l.precos[cond] : null });
  }
  const pecas = linhas.reduce((s, l) => s + l.quantidade, 0);
  const minTot = rep.minimoTotal ?? aj.minimoTotal;
  if (pecas < minTot) return { erro: `O pedido mínimo é de ${minTot} peças no total (somando todos os itens). Este pedido tem ${pecas}; faltam ${minTot - pecas}.` };
  const nome = d.clienteNome.trim().slice(0, 160);
  if (nome.length < 2) return { erro: "Informe o nome da loja ou cliente." };
  let clienteId = d.clienteId ?? null;
  if (clienteId) {
    const c = await db.repCliente.findFirst({ where: { id: clienteId, representanteId: rep.id } });
    if (!c) clienteId = null;
  }
  const doc = (d.clienteDocumento ?? "").trim().slice(0, 30), cidade = (d.clienteCidade ?? "").trim().slice(0, 120), contato = (d.clienteContato ?? "").trim().slice(0, 120);
  if (!clienteId) {
    const ja = await db.repCliente.findFirst({ where: { representanteId: rep.id, nome: { equals: nome, mode: "insensitive" } } });
    clienteId = ja ? ja.id : (await db.repCliente.create({ data: { representanteId: rep.id, nome, documento: doc, cidade, contato } })).id;
  }
  const total = r2(linhas.reduce((s, l) => s + l.quantidade * (l.precoUnit ?? 0), 0));
  const pct = rep.comissaoPct ?? aj.comissaoPadrao;
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const ult = await db.repPedido.aggregate({ _max: { numero: true } });
    const numero = (ult._max.numero ?? 0) + 1;
    try {
      await db.repPedido.create({
        data: {
          numero, representanteId: rep.id, clienteId, clienteNome: nome, clienteDocumento: doc, clienteCidade: cidade, clienteContato: contato,
          observacoes: (d.observacoes ?? "").trim().slice(0, 2000) || null, condicao: cond, status: "recebido", descontoPct: rep.descontoPct,
          total, pecas, comissaoPct: pct, comissaoValor: r2((total * pct) / 100),
          itens: { create: linhas }, eventos: { create: { status: "recebido", por: rep.nome, nota: "Pedido enviado pelo representante" } },
        },
      });
      return { numero };
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e;
    }
  }
  return { erro: "Não foi possível gravar o pedido agora. Tente de novo." };
}

// ───────── Períodos dos filtros (horário de Brasília) ─────────
export const PERIODOS: [string, string][] = [["30d", "Últimos 30 dias"], ["mes", "Este mês"], ["mes-ant", "Mês passado"], ["90d", "Últimos 90 dias"], ["ano", "Este ano"], ["tudo", "Tudo"]];
export function periodo(k: string | undefined, padrao = "30d"): { k: string; nome: string; de: Date | null; ate: Date | null } {
  const chave = PERIODOS.some((p) => p[0] === k) ? k! : padrao;
  const agora = new Date();
  const br = new Date(agora.getTime() - 3 * 3_600_000); // data de Brasília
  const y = br.getUTCFullYear(), m = br.getUTCMonth();
  const inicioMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 1, 3));
  const nome = PERIODOS.find((p) => p[0] === chave)![1];
  if (chave === "30d") return { k: chave, nome, de: new Date(agora.getTime() - 30 * 86_400_000), ate: null };
  if (chave === "90d") return { k: chave, nome, de: new Date(agora.getTime() - 90 * 86_400_000), ate: null };
  if (chave === "mes") return { k: chave, nome, de: inicioMes(y, m), ate: null };
  if (chave === "mes-ant") return { k: chave, nome, de: inicioMes(y, m - 1), ate: inicioMes(y, m) };
  if (chave === "ano") return { k: chave, nome, de: inicioMes(y, 0), ate: null };
  return { k: chave, nome, de: null, ate: null };
}
export const filtroData = (p: { de: Date | null; ate: Date | null }) => (p.de || p.ate ? { criadoEm: { ...(p.de ? { gte: p.de } : {}), ...(p.ate ? { lt: p.ate } : {}) } } : {});

export function senhaTemporaria() {
  const alfa = "abcdefghjkmnpqrstuvwxyz23456789";
  let t = ""; for (let i = 0; i < 10; i++) t += alfa[randomInt(alfa.length)];
  return t;
}
