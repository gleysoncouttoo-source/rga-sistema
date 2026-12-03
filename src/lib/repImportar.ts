// Traz os dados da antiga Área do representante (MySQL do site, via representantes/exportar.php) para o sistema.
// Pode rodar mais de uma vez: o que já veio é atualizado, nada é duplicado e nada criado aqui é apagado.
import "server-only";
import vm from "node:vm";
import { db } from "./db";
import { comissaoPara, lerAjustes, salvarAjuste, statusValido } from "./rep";

type L = Record<string, unknown>;
type Exportado = {
  gerado_em?: string; site_url?: string; usuarios?: L[]; pedidos?: L[]; pedido_itens?: L[]; pedido_condicao?: L[]; rep_condicoes?: L[]; rep_entrega?: L[];
  rep_minimo_total?: L[]; produto_entrega?: L[]; skus?: L[]; precos_codigo?: L[]; precos?: L[]; produtos_extra?: L[]; produtos_ocultos?: L[];
  ajustes?: L[]; materiais?: L[]; dados_js?: string;
};
export type Resumo = { representantes: number; novos: number; pedidos: number; pedidosNovos: number; clientes: number; produtos: number; precos: number; materiais: number; avisos: string[] };

const S = (v: unknown) => (v == null ? "" : String(v));
const N = (v: unknown) => (v == null || v === "" ? null : Number(v));
const dt = (v: unknown) => { const s = S(v); if (!s) return null; const d = new Date(s.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z")); return Number.isNaN(d.getTime()) ? null : d; };
const r2 = (n: number) => Math.round(n * 100) / 100;

export const URL_EXPORTAR = "https://rgaindustria.com.br/representantes/exportar.php";

export async function buscarDoSite(url = URL_EXPORTAR): Promise<Exportado> {
  const token = process.env.SITE_API_TOKEN;
  if (!token) throw new Error("SITE_API_TOKEN não está configurado na Vercel.");
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "X-Rga-Token": token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(50_000) });
  if (r.status === 404) throw new Error("O arquivo representantes/exportar.php ainda não está no site (Hostinger).");
  if (!r.ok) throw new Error(`O site respondeu ${r.status}.`);
  return (await r.json()) as Exportado;
}

/** Lê o catálogo do assets/dados.js do site (window.RGA = {...}) sem rodar nada fora de uma caixa fechada. */
function lerDadosJs(js: string): { produtos: L[] } {
  const caixa: { window: { RGA?: { produtos?: L[] } } } = { window: {} };
  vm.runInNewContext(js, caixa, { timeout: 1000 });
  return { produtos: caixa.window.RGA?.produtos ?? [] };
}

const absoluta = (base: string, f: unknown) => { const s = S(f); return !s ? "" : /^(https?:|data:)/.test(s) ? s : base + s.replace(/^\/+/, ""); };

export async function importarDoSite(d: Exportado, usuario: string): Promise<Resumo> {
  const base = (d.site_url || "https://rgaindustria.com.br/").replace(/\/?$/, "/");
  const res: Resumo = { representantes: 0, novos: 0, pedidos: 0, pedidosNovos: 0, clientes: 0, produtos: 0, precos: 0, materiais: 0, avisos: [] };
  const aj = await lerAjustes();

  // ── ajustes gerais
  for (const a of d.ajustes ?? []) {
    const v = S(a.valor);
    if (a.chave === "condicoes" && v) await salvarAjuste("repCondicoes", v);
    if (a.chave === "whatsapp_pedidos" && v) await salvarAjuste("repWhatsapp", v.replace(/\D/g, ""));
    if (a.chave === "pedido_minimo_total" && /^\d+$/.test(v)) await salvarAjuste("repMinimoTotal", v);
  }

  // ── representantes e clientes (contas de administração do site também entram liberadas, para o dono ver a área como o rep vê)
  const cond = new Map((d.rep_condicoes ?? []).map((c) => [Number(c.usuario_id), c]));
  const ent = new Map((d.rep_entrega ?? []).map((c) => [Number(c.usuario_id), c]));
  const minT = new Map((d.rep_minimo_total ?? []).map((c) => [Number(c.usuario_id), c]));
  const idPorSite = new Map<number, number>();
  for (const u of d.usuarios ?? []) {
    const siteId = Number(u.id);
    const papel = S(u.papel);
    const comprador = papel === "rep" || papel === "cliente";
    const c = cond.get(siteId), e = ent.get(siteId), m = minT.get(siteId);
    const dados = {
      nome: S(u.nome).slice(0, 120) || "Sem nome", email: S(u.email).toLowerCase(), senhaHash: S(u.senha_hash),
      telefone: S(u.telefone), documento: S(u.documento), empresa: S(u.empresa), core: S(u.core), cidade: S(u.cidade), uf: S(u.uf).toUpperCase(), regiao: S(u.regiao),
      tipo: papel === "cliente" ? "cliente" : "rep",
      status: comprador ? (["pendente", "ativo", "bloqueado", "recusado"].includes(S(u.status)) ? S(u.status) : "pendente") : "ativo",
      trocarSenha: Number(u.trocar_senha) === 1,
      condModo: c ? (["geral", "proprio", "adicional"].includes(S(c.modo)) ? S(c.modo) : "geral") : "geral",
      condTexto: c ? S(c.texto) || null : null, descontoPct: c ? N(c.desconto) : null,
      prazoEntrega: e ? S(e.prazo) || null : null, minimoItem: e ? N(e.minimo) : null, minimoTotal: m ? N(m.minimo) : null,
      aprovadoEm: dt(u.aprovado_em), ultimoAcesso: dt(u.ultimo_acesso),
    };
    if (!dados.email) continue;
    const ja = await db.representante.findFirst({ where: { OR: [{ siteId }, { email: dados.email }] } });
    if (ja) {
      // o que já foi mexido no sistema (situação, senha, acesso) não é desfeito ao trazer de novo
      const { status: _s, senhaHash: _h, trocarSenha: _t, aprovadoEm: _a, ultimoAcesso: _u, ...resto } = dados;
      const eraAdminBloqueado = !comprador && ja.status === "bloqueado" && (ja.observacao ?? "").startsWith("Era ");
      await db.representante.update({ where: { id: ja.id }, data: { ...resto, siteId, ...(eraAdminBloqueado ? { status: "ativo", observacao: `Era ${papel} na área do site (conta de administração).` } : {}) } });
      idPorSite.set(siteId, ja.id);
    } else {
      const novo = await db.representante.create({ data: { ...dados, siteId, criadoEm: dt(u.criado_em) ?? new Date(), observacao: comprador ? null : `Era ${papel} na área do site (conta de administração).` } });
      idPorSite.set(siteId, novo.id);
      res.novos++;
    }
    res.representantes++;
  }

  // ── pedidos (mantêm o número do site)
  const itensPor = new Map<number, L[]>();
  for (const i of d.pedido_itens ?? []) { const k = Number(i.pedido_id); itensPor.set(k, [...(itensPor.get(k) ?? []), i]); }
  const condPed = new Map((d.pedido_condicao ?? []).map((c) => [Number(c.pedido_id), S(c.condicao)]));
  const reps = new Map((await db.representante.findMany({ select: { id: true, nome: true, comissaoPct: true, descontoPct: true } })).map((r) => [r.id, r]));
  for (const p of d.pedidos ?? []) {
    const numero = Number(p.id);
    const repId = idPorSite.get(Number(p.usuario_id));
    if (!repId) { res.avisos.push(`Pedido ${numero}: representante não encontrado.`); continue; }
    const status = statusValido(S(p.status)) ? S(p.status) : "recebido";
    const ja = await db.repPedido.findUnique({ where: { numero }, include: { _count: { select: { eventos: true } } } });
    res.pedidos++;
    if (ja) {
      // só acompanha o site enquanto ninguém mexeu no pedido aqui
      if (ja._count.eventos <= 1 && (ja.status !== status || S(ja.resposta) !== S(p.resposta))) {
        await db.repPedido.update({ where: { id: ja.id }, data: { status, resposta: S(p.resposta) || null, comissaoStatus: comissaoPara(status, ja.comissaoStatus), atualizadoEm: dt(p.atualizado_em) ?? new Date() } });
        await db.repPedidoEvento.updateMany({ where: { pedidoId: ja.id }, data: { status } });
      }
      continue;
    }
    const nome = S(p.cliente_nome).slice(0, 160) || "Cliente";
    let cli = await db.repCliente.findFirst({ where: { representanteId: repId, nome: { equals: nome, mode: "insensitive" } } });
    if (!cli) { cli = await db.repCliente.create({ data: { representanteId: repId, nome, documento: S(p.cliente_documento), cidade: S(p.cliente_cidade), contato: S(p.cliente_contato), criadoEm: dt(p.criado_em) ?? new Date() } }); res.clientes++; }
    const its = (itensPor.get(numero) ?? []).map((i) => ({ produtoId: S(i.produto_id), produtoNome: S(i.produto_nome) || S(i.produto_id), codigo: S(i.codigo), variacao: S(i.variacao), quantidade: Number(i.quantidade) || 0, precoUnit: N(i.preco_unit) }));
    const total = r2(its.reduce((s, i) => s + i.quantidade * (i.precoUnit ?? 0), 0));
    const rep = reps.get(repId);
    const pct = rep?.comissaoPct ?? aj.comissaoPadrao;
    const criado = dt(p.criado_em) ?? new Date();
    await db.repPedido.create({
      data: {
        numero, representanteId: repId, clienteId: cli.id, clienteNome: nome, clienteDocumento: S(p.cliente_documento), clienteCidade: S(p.cliente_cidade), clienteContato: S(p.cliente_contato),
        observacoes: S(p.observacoes) || null, condicao: condPed.get(numero) || null, status, resposta: S(p.resposta) || null,
        total, pecas: its.reduce((s, i) => s + i.quantidade, 0), comissaoPct: pct, comissaoValor: r2((total * pct) / 100), comissaoStatus: comissaoPara(status, "prevista"),
        criadoEm: criado, atualizadoEm: dt(p.atualizado_em) ?? criado,
        itens: { create: its }, eventos: { create: { status, por: "Site", nota: "Pedido trazido da área antiga do site", criadoEm: dt(p.atualizado_em) ?? criado } },
      },
    });
    res.pedidosNovos++;
  }

  // ── catálogo: vitrine do site (assets/dados.js) + produtos adicionados no painel do site
  const ocultos = new Set((d.produtos_ocultos ?? []).map((o) => S(o.produto_id)));
  if (d.dados_js) {
    try {
      const { produtos } = lerDadosJs(d.dados_js);
      let ordem = 0;
      for (const p of produtos) {
        if (p.demonstrativo || p.kit || p.oculto) continue;
        const id = S(p.id); if (!id) continue;
        const variacoes = Array.isArray(p.variacoes) ? (p.variacoes as L[]).map((v) => ({ nome: S(v.nome), codigo: S(v.codigo) || undefined, foto: v.foto ? absoluta(base, v.foto) : undefined })) : [];
        const dados = {
          nome: S(p.nomeCurto || p.nome).slice(0, 200), categoria: S(p.categoria) || "fechaduras", uso: S(p.uso) || null, acabamento: S(p.acabamento) || null,
          descricao: S(p.descricao) || null, codigo: S(p.codigo) || null, fotos: JSON.stringify((Array.isArray(p.fotos) ? p.fotos : []).map((f) => absoluta(base, f)).filter(Boolean)),
          variacoes: variacoes.length ? JSON.stringify(variacoes) : null, oculto: ocultos.has(id), ordem: ordem++,
        };
        await db.repProduto.upsert({ where: { id }, update: dados, create: { id, origem: "site", ...dados } });
        res.produtos++;
      }
    } catch (e) {
      res.avisos.push(`Não consegui ler o catálogo do site (assets/dados.js): ${(e as Error).message}`);
    }
  }
  for (const p of d.produtos_extra ?? []) {
    const id = S(p.id); if (!id) continue;
    const USO: Record<string, [string, string | null]> = { quarto: ["fechaduras", "quarto"], banheiro: ["fechaduras", "banheiro"], externa: ["fechaduras", "externa"], sobrepor: ["fechaduras", "sobrepor"], macaneta: ["macanetas", null], acessorio: ["acessorios", null] };
    const [categoria, uso] = USO[S(p.uso)] ?? ["acessorios", null];
    let fotos: string[] = [];
    try { fotos = (JSON.parse(S(p.fotos) || "[]") as string[]).map((f) => `${base}representantes/fotos-produtos/${f}`); } catch { /* sem fotos */ }
    const dados = { nome: S(p.nome), categoria, uso, descricao: S(p.descricao) || null, codigo: S(p.codigo) || null, fotos: JSON.stringify(fotos), oculto: ocultos.has(id), ordem: 1000 };
    await db.repProduto.upsert({ where: { id }, update: dados, create: { id, origem: "sistema", ...dados } });
    res.produtos++;
  }

  // ── preço, prazo, mínimo e SKU por código
  const linhas = new Map<string, { avista?: number | null; cartao?: number | null; parcelado?: number | null; prazo?: string | null; minimo?: number | null; sku?: string | null; oculto?: boolean }>();
  const pega = (k: string) => { if (!linhas.has(k)) linhas.set(k, {}); return linhas.get(k)!; };
  for (const p of d.precos ?? []) { // tabela antiga (1 preço): vale para as 3 condições
    const [pid, cod] = S(p.chave).split("|"); const k = cod || `${pid}|`; const v = N(p.preco);
    if (v != null) Object.assign(pega(k), { avista: v, cartao: v, parcelado: v });
  }
  for (const p of d.precos_codigo ?? []) Object.assign(pega(S(p.codigo)), { avista: N(p.atacado_avista), cartao: N(p.cartao), parcelado: N(p.parcelado_atacado) });
  for (const p of d.produto_entrega ?? []) { const k = S(p.produto_id); Object.assign(pega(k.includes("|") || /[A-Z]/.test(k) ? k : `${k}|`), { prazo: S(p.prazo) || null, minimo: N(p.minimo) }); }
  for (const p of d.skus ?? []) Object.assign(pega(S(p.chave)), { sku: S(p.sku) || null });
  const idsProduto = new Set((await db.repProduto.findMany({ select: { id: true } })).map((p) => p.id));
  for (const o of ocultos) if (!idsProduto.has(o)) pega(o).oculto = true;
  for (const [chave, v] of linhas) {
    if (!chave || chave.length > 160) continue;
    await db.repPreco.upsert({ where: { chave }, update: v, create: { chave, ...v } });
    res.precos++;
  }

  // ── materiais para os representantes
  for (const m of d.materiais ?? []) {
    const titulo = S(m.titulo) || S(m.nome_original);
    if (await db.repMaterial.findFirst({ where: { titulo, nome: S(m.nome_original) } })) continue;
    const conteudo = S(m.conteudo);
    if (!conteudo) { res.avisos.push(`Material "${titulo}" é grande demais para trazer sozinho (mais de 3 MB): envie de novo em Representantes → Catálogo e preços → Materiais.`); continue; }
    const ext = S(m.arquivo).split(".").pop()?.toLowerCase() ?? "";
    const tipo = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", zip: "application/zip", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", mp4: "video/mp4" }[ext] ?? "application/octet-stream";
    await db.repMaterial.create({ data: { titulo, nome: S(m.nome_original), tamanho: Number(m.tamanho) || 0, arquivo: `data:${tipo};base64,${conteudo}`, criadoEm: dt(m.criado_em) ?? new Date() } });
    res.materiais++;
  }

  await salvarAjusteLivre("repImportadoEm", new Date().toISOString());
  await db.auditoria.create({ data: { usuario, acao: "trouxe dados da área do representante do site", detalhe: `${res.representantes} contas, ${res.pedidos} pedidos (${res.pedidosNovos} novos), ${res.produtos} produtos` } });
  return res;
}

async function salvarAjusteLivre(chave: string, valor: string) {
  await db.configuracao.upsert({ where: { chave }, update: { valor }, create: { chave, valor } });
}
