// Painel da loja da Shopee (os números do início do Seller Centre), puxados pela API.
// Fica guardado 15 minutos (Configuracao "shopeePainel") para a tela abrir rápido.
// Visitantes, cliques no produto e taxa de conversão NÃO existem na API aberta da Shopee.
import "server-only";
import { db } from "@/lib/db";
import { chamar, configShopee, loja, lojasConectadas } from "@/lib/shopeeApi";

export type Numeros = { vendas: number; pedidos: number };
export type Painel = {
  em: string; // quando foi puxado (ISO)
  aProcessar: number | null; // READY_TO_SHIP
  processados: number | null; // PROCESSED
  cancelamentos: number | null; // IN_CANCEL (pedido de cancelamento esperando resposta)
  devolucoes: number | null; // devoluções/reembolsos em aberto
  hoje: Numeros; ontem: Numeros; semana: Numeros; semanaPassada: Numeros;
  ads: { saldo: number | null; hoje: AdsDia; ontem: AdsDia; semana: AdsDia } | null;
  /** Anúncios que mais venderam (unidades e valor), por período. Painéis antigos no cache não têm. */
  ranking?: Record<Periodo, Vendido[]>;
  erros: string[];
};
export type Periodo = "hoje" | "ontem" | "semana" | "semanaPassada";
export type Vendido = { chave: string; nome: string; foto: string | null; loja: string; un: number; valor: number };
type AdsDia = { gasto: number; vendas: number; roas: number | null };

const CHAVE = "shopeePainel";
const VALIDADE = 15 * 60_000;
const agora = () => Math.floor(Date.now() / 1000);
type Loja = { shopId: string; token: string };

// Dia no horário de Brasília (UTC-3, sem horário de verão)
const BR = 3 * 3600;
const inicioDia = (seg: number) => Math.floor((seg - BR) / 86400) * 86400 + BR;
function inicioSemana(seg: number) { // domingo 00:00
  const d = inicioDia(seg);
  const dow = new Date((d - BR) * 1000).getUTCDay();
  return d - dow * 86400;
}
const ddmmaaaa = (seg: number) => { const d = new Date((seg - BR) * 1000); return `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`; };

/** Números dos pedidos com a situação pedida (últimos 30 dias, em janelas de 15 dias). */
async function contar(l: Loja, status: string) {
  const ate = agora();
  let n = 0;
  for (let de = ate - 30 * 86400; de < ate; de += 15 * 86400 - 60) {
    let cursor = "";
    for (;;) {
      const j = await chamar<{ response: { order_list: unknown[]; more: boolean; next_cursor: string } }>("GET", "/api/v2/order/get_order_list", {
        time_range_field: "create_time", time_from: de, time_to: Math.min(ate, de + 15 * 86400 - 60), page_size: 100, cursor, order_status: status,
      }, l);
      n += j.response?.order_list?.length ?? 0;
      if (!j.response?.more) break;
      cursor = j.response.next_cursor;
    }
  }
  return n;
}

/** Pedidos criados desde o domingo da semana passada, com valor e situação. */
async function pedidosDesde(l: Loja, de: number) {
  const sns: string[] = [];
  let cursor = "";
  for (;;) {
    const j = await chamar<{ response: { order_list: { order_sn: string }[]; more: boolean; next_cursor: string } }>("GET", "/api/v2/order/get_order_list", {
      time_range_field: "create_time", time_from: de, time_to: agora(), page_size: 100, cursor,
    }, l);
    sns.push(...(j.response?.order_list ?? []).map((o) => o.order_sn));
    if (!j.response?.more) break;
    cursor = j.response.next_cursor;
  }
  type ItemApi = { item_id: number; item_name: string; model_quantity_purchased?: number; model_discounted_price?: number; model_original_price?: number; image_info?: { image_url?: string } };
  const out: { criado: number; valor: number; status: string; itens: { id: string; nome: string; foto: string | null; un: number; valor: number }[] }[] = [];
  for (let i = 0; i < sns.length; i += 50) {
    const j = await chamar<{ response: { order_list: { create_time: number; total_amount?: number; order_status: string; item_list?: ItemApi[] }[] } }>("GET", "/api/v2/order/get_order_detail", {
      order_sn_list: sns.slice(i, i + 50).join(","), response_optional_fields: "total_amount,item_list",
    }, l);
    for (const o of j.response?.order_list ?? []) {
      const itens = (o.item_list ?? []).map((it) => {
        const un = it.model_quantity_purchased ?? 0;
        return { id: String(it.item_id), nome: it.item_name, foto: it.image_info?.image_url ?? null, un, valor: un * (it.model_discounted_price ?? it.model_original_price ?? 0) };
      });
      // Valor de vendas = preço dos produtos vendidos (sem frete pago pelo comprador), como no relatório de vendas.
      const valor = itens.length ? itens.reduce((t, x) => t + x.valor, 0) : (o.total_amount ?? 0);
      out.push({ criado: o.create_time, valor, status: o.order_status, itens });
    }
  }
  return out;
}

async function devolucoesAbertas(l: Loja) {
  const j = await chamar<{ response: { return?: { status: string }[]; more?: boolean } }>("GET", "/api/v2/returns/get_return_list", {
    page_no: 0, page_size: 100, create_time_from: agora() - 30 * 86400, create_time_to: agora(),
  }, l);
  return (j.response?.return ?? []).filter((r) => ["REQUESTED", "PROCESSING", "JUDGING", "SELLER_DISPUTE"].includes(r.status)).length;
}

async function ads(l: Loja, hoje: number, semana: number) {
  let saldo: number | null = null;
  try {
    const b = await chamar<{ response: { total_balance?: number } }>("GET", "/api/v2/ads/get_total_balance", {}, l);
    saldo = b.response?.total_balance ?? null;
  } catch { /* sem saldo: segue com o desempenho */ }
  const de = Math.min(semana, hoje - 86400);
  const d = await chamar<{ response: { date: string; expense?: number; broad_gmv?: number }[] }>("GET", "/api/v2/ads/get_all_cpc_ads_daily_performance", {
    start_date: ddmmaaaa(de), end_date: ddmmaaaa(hoje),
  }, l);
  const dias = (d.response ?? []).map((x) => ({ dia: x.date, gasto: x.expense ?? 0, vendas: x.broad_gmv ?? 0 }));
  const soma = (f: (k: string) => boolean): AdsDia => {
    const s = dias.filter((x) => f(x.dia)).reduce((t, x) => ({ gasto: t.gasto + x.gasto, vendas: t.vendas + x.vendas }), { gasto: 0, vendas: 0 });
    return { ...s, roas: s.gasto > 0 ? s.vendas / s.gasto : null };
  };
  const kHoje = ddmmaaaa(hoje), kOntem = ddmmaaaa(hoje - 86400);
  const naSemana = new Set(Array.from({ length: 7 }, (_, i) => ddmmaaaa(semana + i * 86400)));
  return { saldo, hoje: soma((k) => k === kHoje), ontem: soma((k) => k === kOntem), semana: soma((k) => naSemana.has(k)) };
}

async function puxar(shopId: string): Promise<Painel> {
  const l = await loja(shopId);
  const nomeLoja = l.con.nomeLoja ?? `Loja ${shopId}`;
  const erros: string[] = [];
  const tenta = async <T,>(nome: string, f: () => Promise<T>): Promise<T | null> => {
    try { return await f(); } catch (e) { erros.push(`${nome}: ${e instanceof Error ? e.message : e}`); return null; }
  };
  const t = agora(), hoje = inicioDia(t), semana = inicioSemana(t), semanaPassada = semana - 7 * 86400;
  const [aProcessar, processados, cancelamentos, devolucoes, pedidos, propaganda] = await Promise.all([
    tenta("Envios a processar", () => contar(l, "READY_TO_SHIP")),
    tenta("Envios processados", () => contar(l, "PROCESSED")),
    tenta("Cancelamentos", () => contar(l, "IN_CANCEL")),
    tenta("Devoluções", () => devolucoesAbertas(l)),
    tenta("Vendas", () => pedidosDesde(l, semanaPassada)),
    tenta("Shopee Ads", () => ads(l, hoje, semana)),
  ]);
  const vale = (pedidos ?? []).filter((p) => p.status !== "UNPAID" && p.status !== "CANCELLED");
  const soma = (de: number, ate: number): Numeros => {
    const ps = vale.filter((p) => p.criado >= de && p.criado < ate);
    return { vendas: ps.reduce((s, p) => s + p.valor, 0), pedidos: ps.length };
  };
  const ranking = (de: number, ate: number): Vendido[] => {
    const m = new Map<string, Vendido>();
    for (const p of vale) if (p.criado >= de && p.criado < ate) for (const it of p.itens) {
      const k = `${shopId}:${it.id}`;
      const v = m.get(k) ?? { chave: k, nome: it.nome, foto: it.foto, loja: nomeLoja, un: 0, valor: 0 };
      v.un += it.un; v.valor += it.valor;
      m.set(k, v);
    }
    return topo([...m.values()]);
  };
  return {
    em: new Date().toISOString(), aProcessar, processados, cancelamentos, devolucoes,
    hoje: soma(hoje, t + 1), ontem: soma(hoje - 86400, hoje), semana: soma(semana, t + 1), semanaPassada: soma(semanaPassada, semana),
    ads: propaganda, erros,
    ranking: pedidos ? { hoje: ranking(hoje, t + 1), ontem: ranking(hoje - 86400, hoje), semana: ranking(semana, t + 1), semanaPassada: ranking(semanaPassada, semana) } : undefined,
  };
}

const TOPO = 20;
const topo = (vs: Vendido[]) => vs.sort((a, b) => b.un - a.un || b.valor - a.valor).slice(0, TOPO);
function juntarRanking(a: Painel["ranking"], b: Painel["ranking"]): Painel["ranking"] {
  if (!a || !b) return a ?? b;
  const r = {} as Record<Periodo, Vendido[]>;
  for (const k of ["hoje", "ontem", "semana", "semanaPassada"] as Periodo[]) r[k] = topo([...(a[k] ?? []), ...(b[k] ?? [])]);
  return r;
}

/** Painel de uma loja, guardado até 15 min (ou puxado de novo). */
async function painelLoja(shopId: string, forcar: boolean): Promise<Painel> {
  const chave = `${CHAVE}:${shopId}`;
  const guardado = await db.configuracao.findUnique({ where: { chave } });
  if (guardado && !forcar) {
    try {
      const p = JSON.parse(guardado.valor) as Painel;
      if (p.ranking && Date.now() - new Date(p.em).getTime() < VALIDADE) return p;
    } catch { /* refaz */ }
  }
  const p = await puxar(shopId);
  await db.configuracao.upsert({ where: { chave }, update: { valor: JSON.stringify(p) }, create: { chave, valor: JSON.stringify(p) } });
  return p;
}

const somaN = (a: Numeros, b: Numeros): Numeros => ({ vendas: a.vendas + b.vendas, pedidos: a.pedidos + b.pedidos });
const somaNul = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
const somaAds = (a: AdsDia, b: AdsDia): AdsDia => { const gasto = a.gasto + b.gasto, vendas = a.vendas + b.vendas; return { gasto, vendas, roas: gasto > 0 ? vendas / gasto : null }; };

/** Soma os painéis de várias lojas (opção "Todas as lojas"). */
export function somarPaineis(ps: Painel[]): Painel {
  return ps.reduce((a, b) => ({
    em: a.em < b.em ? a.em : b.em,
    aProcessar: somaNul(a.aProcessar, b.aProcessar), processados: somaNul(a.processados, b.processados),
    cancelamentos: somaNul(a.cancelamentos, b.cancelamentos), devolucoes: somaNul(a.devolucoes, b.devolucoes),
    hoje: somaN(a.hoje, b.hoje), ontem: somaN(a.ontem, b.ontem), semana: somaN(a.semana, b.semana), semanaPassada: somaN(a.semanaPassada, b.semanaPassada),
    ads: !a.ads ? b.ads : !b.ads ? a.ads : { saldo: somaNul(a.ads.saldo, b.ads.saldo), hoje: somaAds(a.ads.hoje, b.ads.hoje), ontem: somaAds(a.ads.ontem, b.ads.ontem), semana: somaAds(a.ads.semana, b.ads.semana) },
    ranking: juntarRanking(a.ranking, b.ranking),
    erros: [...a.erros, ...b.erros],
  }));
}

/**
 * Painel de uma loja (shopId) ou de todas somadas ("todas"). null = nenhuma loja conectada.
 * Uma loja que falhar inteira entra só como erro, sem derrubar as outras.
 */
export async function painelShopee(qual: string = "todas", forcar = false): Promise<Painel | null> {
  if (!configShopee()) return null;
  const lojas = await lojasConectadas();
  const alvo = qual === "todas" ? lojas : lojas.filter((l) => l.shopId === qual);
  if (!alvo.length) return null;
  const ps = await Promise.all(alvo.map(async (l) => {
    try { return await painelLoja(l.shopId, forcar); } catch (e) {
      const vazio: Numeros = { vendas: 0, pedidos: 0 };
      return { em: new Date().toISOString(), aProcessar: null, processados: null, cancelamentos: null, devolucoes: null, hoje: vazio, ontem: vazio, semana: vazio, semanaPassada: vazio, ads: null,
        erros: [`${l.nomeLoja ?? l.shopId}: ${e instanceof Error ? e.message : e}`] } as Painel;
    }
  }));
  if (alvo.length > 1) for (const [i, p] of ps.entries()) p.erros = p.erros.map((e) => (e.startsWith(alvo[i].nomeLoja ?? alvo[i].shopId) ? e : `${alvo[i].nomeLoja ?? alvo[i].shopId} · ${e}`));
  return somarPaineis(ps);
}
