// Oferta Relâmpago automática da loja Shopee: copia a última oferta feita na loja
// (mesmos produtos, preços, estoque e limite por cliente) para os próximos horários livres.
// Liga/desliga só pelo Diretor (Vendas → Oferta relâmpago). Roda 1x por dia (Vercel Cron) e ao abrir a tela.
import "server-only";
import { db } from "@/lib/db";
import { chamar, configShopee, loja } from "@/lib/shopeeApi";

type Loja = { shopId: string; token: string };
type Oferta = { flash_sale_id: number; timeslot_id: number; status: number; start_time: number; end_time: number; enabled_item_count?: number; item_count?: number; type?: number };
type Horario = { timeslot_id: number; start_time: number; end_time: number };
type ItemInfo = { item_id: number; item_name?: string; status?: number; input_promotion_price?: number; campaign_stock?: number; stock?: number; purchase_limit?: number };
type Variacao = { item_id: number; model_id: number; model_name?: string; status?: number; input_promotion_price?: number; campaign_stock?: number; stock?: number; purchase_limit?: number };
type ItemNovo = { item_id: number; purchase_limit: number; models?: { model_id: number; input_promo_price: number; stock: number }[]; item_input_promo_price?: number; item_stock?: number };

const CHAVES = { ligada: "shopee_oferta_auto", dias: "shopee_oferta_dias", modelo: "shopee_oferta_modelo", ultima: "shopee_oferta_ultima", chat: "shopee_chat_auto" } as const;
export type Resultado = { quando: string; criadas: number; itens: number; avisos: string[]; erro?: string };

async function lerCfg(chave: string) {
  return (await db.configuracao.findUnique({ where: { chave } }))?.valor ?? null;
}
async function gravarCfg(chave: string, valor: string) {
  await db.configuracao.upsert({ where: { chave }, create: { chave, valor }, update: { valor } });
}

export async function situacaoOferta() {
  const [ligada, dias, modelo, ultima, chat] = await Promise.all([lerCfg(CHAVES.ligada), lerCfg(CHAVES.dias), lerCfg(CHAVES.modelo), lerCfg(CHAVES.ultima), lerCfg(CHAVES.chat)]);
  return {
    ligada: ligada === "1",
    dias: Number(dias) || 2,
    modeloFixo: modelo || null, // oferta escolhida pelo Diretor; vazio = a mais recente feita na loja
    ultima: ultima ? (JSON.parse(ultima) as Resultado) : null,
    chatLigado: chat === "1",
  };
}
export const ligarOferta = (v: boolean) => gravarCfg(CHAVES.ligada, v ? "1" : "0");
export const ligarChat = (v: boolean) => gravarCfg(CHAVES.chat, v ? "1" : "0");
export const mudarDias = (d: number) => gravarCfg(CHAVES.dias, String(Math.min(7, Math.max(1, Math.round(d)))));
export const mudarModelo = (id: string) => gravarCfg(CHAVES.modelo, id);

const agora = () => Math.floor(Date.now() / 1000);

/** Todas as ofertas relâmpago da loja (próximas, acontecendo e encerradas). */
export async function listarOfertas(l?: Loja): Promise<Oferta[]> {
  l ??= await loja();
  const out: Oferta[] = [];
  for (let offset = 0; offset <= 1000; offset += 100) {
    const j = await chamar<{ response?: { total_count?: number; flash_sale_list?: Oferta[] } }>("GET", "/api/v2/shop_flash_sale/get_shop_flash_sale_list", { type: 0, offset, limit: 100 }, l);
    const lista = j.response?.flash_sale_list ?? [];
    out.push(...lista);
    if (lista.length < 100 || out.length >= (j.response?.total_count ?? 0)) break;
  }
  return out;
}

/** Produtos de uma oferta: itens sem variação e variações. */
export async function itensDaOferta(flashSaleId: number, l?: Loja) {
  l ??= await loja();
  const info: ItemInfo[] = [], models: Variacao[] = [];
  for (let offset = 0; offset <= 1000; offset += 100) {
    const j = await chamar<{ response?: { total_count?: number; item_info?: ItemInfo[]; models?: Variacao[] } }>("GET", "/api/v2/shop_flash_sale/get_shop_flash_sale_items", { flash_sale_id: flashSaleId, offset, limit: 100 }, l);
    const r = j.response ?? {};
    info.push(...(r.item_info ?? []));
    models.push(...(r.models ?? []));
    if ((r.item_info ?? []).length < 100) break;
  }
  return { info, models };
}

const estoque = (campanha?: number, loja?: number) => {
  let e = campanha && campanha > 0 ? campanha : 1;
  if (loja && loja > 0 && loja < e) e = loja; // não promete mais do que tem
  return Math.max(1, Math.floor(e));
};

/** Monta a lista para add_shop_flash_sale_items com o que estava ligado na oferta copiada. */
export function montarItens(info: ItemInfo[], models: Variacao[]): ItemNovo[] {
  const out: ItemNovo[] = [];
  for (const it of info) {
    const vars = models.filter((m) => m.item_id === it.item_id && m.model_id > 0 && m.status === 1 && (m.input_promotion_price ?? 0) > 0);
    if (models.some((m) => m.item_id === it.item_id && m.model_id > 0)) {
      if (!vars.length) continue;
      out.push({
        item_id: it.item_id, purchase_limit: vars[0].purchase_limit ?? it.purchase_limit ?? 0,
        models: vars.map((m) => ({ model_id: m.model_id, input_promo_price: m.input_promotion_price!, stock: estoque(m.campaign_stock, m.stock) })),
      });
    } else {
      if (it.status !== 1 || !(it.input_promotion_price && it.input_promotion_price > 0)) continue;
      out.push({ item_id: it.item_id, purchase_limit: it.purchase_limit ?? 0, item_input_promo_price: it.input_promotion_price, item_stock: estoque(it.campaign_stock, it.stock) });
    }
  }
  return out;
}

/** Oferta a copiar: a escolhida pelo Diretor ou a mais recente feita na loja (não criada pelo sistema). */
async function escolherModelo(ofertas: Oferta[], fixo: string | null) {
  const validas = ofertas.filter((o) => o.status === 1 && (o.enabled_item_count ?? o.item_count ?? 0) > 0);
  if (fixo) {
    const f = ofertas.find((o) => String(o.flash_sale_id) === fixo);
    if (f) return f;
  }
  const nossas = new Set((await db.shopeeOfertaCriada.findMany({ select: { flashSaleId: true } })).map((o) => o.flashSaleId));
  const ordenar = (a: Oferta, b: Oferta) => b.start_time - a.start_time;
  return validas.filter((o) => !nossas.has(String(o.flash_sale_id))).sort(ordenar)[0] ?? validas.sort(ordenar)[0] ?? null;
}

let rodando: Promise<Resultado> | null = null;

/** Cria as ofertas dos próximos horários livres. Só faz algo se estiver ligada (ou forcar=true pelo botão do Diretor). */
export function duplicarOfertas(forcar = false): Promise<Resultado> {
  rodando ??= (async () => {
    const res: Resultado = { quando: new Date().toISOString(), criadas: 0, itens: 0, avisos: [] };
    try {
      const cfg = await situacaoOferta();
      if (!cfg.ligada && !forcar) return res;
      if (!configShopee()) throw new Error("A ligação com a Shopee não está configurada.");
      const l = await loja();
      const ofertas = await listarOfertas(l);
      const modelo = await escolherModelo(ofertas, cfg.modeloFixo);
      if (!modelo) throw new Error("Não achei nenhuma oferta relâmpago feita na loja para copiar. Crie uma no Seller Centre e o sistema passa a repetir.");
      const { info, models } = await itensDaOferta(modelo.flash_sale_id, l);
      const itens = montarItens(info, models);
      if (!itens.length) throw new Error(`A oferta ${modelo.flash_sale_id} não tem produtos ligados para copiar.`);

      const ini = agora() + 120, fim = ini + cfg.dias * 86400;
      const h = await chamar<{ response?: Horario[] }>("GET", "/api/v2/shop_flash_sale/get_time_slot_id", { start_time: ini, end_time: fim }, l);
      const ocupados = new Set(ofertas.filter((o) => o.status !== 0).map((o) => o.timeslot_id));
      const livres = (h.response ?? []).filter((s) => !ocupados.has(s.timeslot_id) && s.start_time >= ini).sort((a, b) => a.start_time - b.start_time);

      const recusas = new Map<string, number>();
      for (const s of livres) {
        try {
          const c = await chamar<{ response?: { flash_sale_id?: number } }>("POST", "/api/v2/shop_flash_sale/create_shop_flash_sale", {}, l, { timeslot_id: s.timeslot_id });
          const id = c.response?.flash_sale_id;
          if (!id) throw new Error("a Shopee não devolveu o número da oferta");
          const falhas: string[] = [];
          for (let i = 0; i < itens.length; i += 50) {
            const a = await chamar<{ response?: { failed_items?: { item_id?: number; model_id?: number; err_msg?: string; unqualified_conditions?: { unqualified_msg?: string }[] }[] } }>(
              "POST", "/api/v2/shop_flash_sale/add_shop_flash_sale_items", {}, l, { flash_sale_id: id, items: itens.slice(i, i + 50) });
            for (const f of a.response?.failed_items ?? []) {
              const nome = info.find((x) => x.item_id === f.item_id)?.item_name ?? `anúncio ${f.item_id}`;
              const motivo = f.err_msg || f.unqualified_conditions?.map((u) => u.unqualified_msg).filter(Boolean).join("; ") || "recusado";
              falhas.push(`${nome}${f.model_id ? ` (variação ${f.model_id})` : ""}: ${motivo}`);
            }
          }
          const postos = itens.reduce((t, x) => t + (x.models?.length ?? 1), 0) - falhas.length;
          await db.shopeeOfertaCriada.create({
            data: { flashSaleId: String(id), timeslotId: String(s.timeslot_id), inicio: new Date(s.start_time * 1000), fim: new Date(s.end_time * 1000), modeloId: String(modelo.flash_sale_id), itens: Math.max(0, postos), falhas: falhas.length ? falhas.join("\n") : null },
          });
          res.criadas++; res.itens += Math.max(0, postos);
          for (const f of falhas) recusas.set(f, (recusas.get(f) ?? 0) + 1);
        } catch (e) {
          res.avisos.push(`Horário ${new Date(s.start_time * 1000).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      for (const [f, n] of recusas) res.avisos.push(`Recusado pela Shopee em ${n} horário(s): ${f}`);
      if (!livres.length) res.avisos.push(`Todos os horários dos próximos ${cfg.dias} dia(s) já têm oferta.`);
      return res;
    } catch (e) {
      res.erro = e instanceof Error ? e.message : String(e);
      return res;
    } finally {
      if (cfgDeveGravar(res)) await gravarCfg(CHAVES.ultima, JSON.stringify(res));
    }
  })().finally(() => { rodando = null; });
  return rodando;
}
const cfgDeveGravar = (r: Resultado) => r.criadas > 0 || r.avisos.length > 0 || !!r.erro;

/** Ao desligar: desativa as próximas ofertas que o próprio sistema criou (as feitas à mão ficam como estão). */
export async function desativarProximasDoSistema() {
  const proximas = await db.shopeeOfertaCriada.findMany({ where: { inicio: { gt: new Date() }, desligada: false } });
  if (!proximas.length) return 0;
  const l = await loja();
  let n = 0;
  for (const o of proximas) {
    try {
      await chamar("POST", "/api/v2/shop_flash_sale/update_shop_flash_sale", {}, l, { flash_sale_id: Number(o.flashSaleId), status: 2 });
      await db.shopeeOfertaCriada.update({ where: { id: o.id }, data: { desligada: true } });
      n++;
    } catch { /* já começou ou foi apagada na loja */ }
  }
  return n;
}

/** Roda "de carona" quando alguém abre a tela e a última rodada tem mais de 6 horas. */
export async function duplicarSeAntigo() {
  const cfg = await situacaoOferta();
  if (!cfg.ligada || !configShopee()) return false;
  const ultima = cfg.ultima ? new Date(cfg.ultima.quando).getTime() : 0;
  const marca = await lerCfg("shopee_oferta_tentativa");
  const tentativa = marca ? Number(marca) : 0;
  if (Date.now() - Math.max(ultima, tentativa) < 6 * 3600_000) return false;
  await gravarCfg("shopee_oferta_tentativa", String(Date.now()));
  return true;
}
