// Emissão de NF-e pelo sistema, pela emissora Focus NFe (https://focusnfe.com.br).
// A nota sai do pedido do representante com produtos, cliente e impostos já preenchidos.
// Nota de produção autorizada: PDF e XML vão para o pedido (o representante baixa em /rep), o pedido vira "Faturado"
// e a comissão passa a ser calculada sobre o valor da nota.
import "server-only";
import { db } from "./db";
import { auditar } from "./auth";
import { anexarNota } from "./repNotas";
import { mudarStatus } from "./repPedidos";
import { comissaoPara } from "./rep";

const r2 = (n: number) => Math.round(n * 100) / 100;
export const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D+/g, "");

// ───────── Configuração (tabela Configuracao, chaves nfe*) ─────────
export const PADRAO = {
  nfeAmbiente: "homologacao",
  nfeTokenHomologacao: "",
  nfeTokenProducao: "",
  nfeCnpj: "49991514000145",
  nfeUf: "",
  nfeNatureza: "Venda de produção do estabelecimento",
  nfeCfopDentro: "5101",
  nfeCfopFora: "6101",
  nfeCsosn: "102",
  nfeCreditoPct: "",
  nfePisCofins: "49",
  nfeNcmFechaduras: "83014000",
  nfeNcmMacanetas: "83024100",
  nfeNcmAcessorios: "",
  nfeInfo: "Documento emitido por ME ou EPP optante pelo Simples Nacional. Não gera direito a crédito fiscal de IPI.",
  nfeFrete: "1",
};
export type ConfigNfe = typeof PADRAO;
export type Ambiente = "homologacao" | "producao";

export async function lerConfigNfe(): Promise<ConfigNfe> {
  const rows = await db.configuracao.findMany({ where: { chave: { startsWith: "nfe" } } });
  const m = Object.fromEntries(rows.map((r) => [r.chave, r.valor]));
  const c = { ...PADRAO } as ConfigNfe;
  for (const k of Object.keys(PADRAO) as (keyof ConfigNfe)[]) if (m[k] !== undefined) c[k] = m[k];
  return c;
}
export async function salvarConfigNfe(dados: Partial<ConfigNfe>) {
  for (const [chave, valor] of Object.entries(dados)) {
    if (!(chave in PADRAO) || valor === undefined) continue;
    await db.configuracao.upsert({ where: { chave }, update: { valor }, create: { chave, valor } });
  }
}

/** Senha da emissora do ambiente: a da tela vale; senão a da Vercel (FOCUS_NFE_TOKEN / FOCUS_NFE_TOKEN_HOMOLOGACAO). */
export function tokenDo(c: ConfigNfe, amb: Ambiente) {
  return amb === "producao" ? c.nfeTokenProducao || process.env.FOCUS_NFE_TOKEN || "" : c.nfeTokenHomologacao || process.env.FOCUS_NFE_TOKEN_HOMOLOGACAO || "";
}
export const hostDo = (amb: Ambiente) => process.env.FOCUS_NFE_HOST || (amb === "producao" ? "https://api.focusnfe.com.br" : "https://homologacao.focusnfe.com.br");
export const nomeAmbiente = (a: string) => (a === "producao" ? "Produção (vale de verdade)" : "Teste (homologação, sem valor)");

export function pendenciasConfig(c: ConfigNfe) {
  const p: string[] = [];
  if (!tokenDo(c, c.nfeAmbiente as Ambiente)) p.push(`a senha (token) da Focus NFe do ambiente ${c.nfeAmbiente === "producao" ? "de produção" : "de teste"}`);
  if (soDigitos(c.nfeCnpj).length !== 14) p.push("o CNPJ da R.G.A");
  if (!/^[A-Z]{2}$/.test(c.nfeUf)) p.push("o estado (UF) da R.G.A");
  if (c.nfeCsosn === "101" && !(Number(c.nfeCreditoPct.replace(",", ".")) > 0)) p.push("a alíquota do crédito de ICMS (CSOSN 101)");
  return p;
}

// ───────── Tabelas de escolha ─────────
export const CSOSN: [string, string][] = [
  ["101", "101 · Tributada pelo Simples com permissão de crédito"],
  ["102", "102 · Tributada pelo Simples sem permissão de crédito"],
  ["103", "103 · Isenção do ICMS no Simples (faixa de receita)"],
  ["400", "400 · Não tributada pelo Simples"],
  ["500", "500 · ICMS cobrado antes por substituição tributária"],
];
export const PIS_COFINS: [string, string][] = [["49", "49 · Outras operações de saída"], ["99", "99 · Outras operações"], ["07", "07 · Operação isenta"], ["08", "08 · Sem incidência"]];
export const IND_IE: [string, string][] = [["1", "Contribuinte do ICMS (tem inscrição estadual)"], ["2", "Contribuinte isento de inscrição"], ["9", "Não contribuinte (consumidor final)"]];
export const FRETE: [string, string][] = [["0", "Por conta da R.G.A (CIF)"], ["1", "Por conta do cliente (FOB)"], ["2", "Por conta de terceiros"], ["9", "Sem frete (cliente retira)"]];
export const PAGAMENTO: [string, string][] = [["15", "Boleto"], ["17", "Pix"], ["01", "Dinheiro"], ["03", "Cartão de crédito"], ["04", "Cartão de débito"], ["05", "Crédito na loja"], ["90", "Sem pagamento"], ["99", "Outros"]];
export const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
export const pagamentoDaCondicao = (c: string | null | undefined) => (c === "cartao" ? "03" : "15");
export const STATUS_NFE: Record<string, string> = { processando: "Processando", autorizado: "Autorizada", erro: "Com erro", cancelado: "Cancelada" };
export const classeNfe = (s: string) => (s === "autorizado" ? "ok" : s === "erro" ? "erro" : s === "cancelado" ? "" : "alerta");

// ───────── Consulta de CNPJ (BrasilAPI, dados públicos da Receita) ─────────
export type DadosCnpj = { nome: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string; cep: string; telefone: string; email: string };
export async function buscarCnpj(cnpj: string): Promise<DadosCnpj | { erro: string }> {
  const d = soDigitos(cnpj);
  if (d.length !== 14) return { erro: "Digite os 14 números do CNPJ." };
  try {
    const r = await fetch(`${process.env.BRASILAPI_HOST || "https://brasilapi.com.br"}/api/cnpj/v1/${d}`, { cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (r.status === 404) return { erro: "CNPJ não encontrado na Receita." };
    if (!r.ok) return { erro: "A consulta do CNPJ não respondeu agora. Preencha à mão ou tente de novo." };
    const j = (await r.json()) as Record<string, string | null>;
    const s = (k: string) => String(j[k] ?? "").trim();
    return {
      nome: s("razao_social"), logradouro: [s("descricao_tipo_de_logradouro"), s("logradouro")].filter(Boolean).join(" "), numero: s("numero"), complemento: s("complemento"),
      bairro: s("bairro"), cidade: s("municipio"), uf: s("uf").toUpperCase(), cep: soDigitos(s("cep")), telefone: soDigitos(s("ddd_telefone_1")), email: s("email").toLowerCase(),
    };
  } catch {
    return { erro: "A consulta do CNPJ não respondeu agora. Preencha à mão ou tente de novo." };
  }
}

// ───────── Dados fiscais dos produtos ─────────
/** NCM de cada código: o que já foi usado numa nota; senão o padrão da categoria do produto. */
export async function ncmDosCodigos(itens: { codigo: string; produtoId: string }[], c: ConfigNfe) {
  const codigos = [...new Set(itens.map((i) => i.codigo.toUpperCase()).filter(Boolean))];
  const [salvos, prods] = await Promise.all([
    db.fiscalProduto.findMany({ where: { codigo: { in: codigos } } }),
    db.repProduto.findMany({ where: { id: { in: [...new Set(itens.map((i) => i.produtoId))] } }, select: { id: true, categoria: true } }),
  ]);
  const porCod = new Map(salvos.map((s) => [s.codigo, s]));
  const cat = new Map(prods.map((p) => [p.id, p.categoria]));
  const padrao = (categoria?: string) => (categoria === "macanetas" ? c.nfeNcmMacanetas : categoria === "acessorios" ? c.nfeNcmAcessorios : c.nfeNcmFechaduras);
  return itens.map((i) => {
    const s = porCod.get(i.codigo.toUpperCase());
    return { ncm: s?.ncm ?? padrao(cat.get(i.produtoId)), cest: s?.cest ?? "", origem: s?.origem ?? 0, unidade: s?.unidade ?? "UN", lembrado: !!s };
  });
}

// ───────── Montagem da nota ─────────
export type ItemNota = { codigo: string; descricao: string; ncm: string; cest: string; cfop: string; origem: number; unidade: string; quantidade: number; preco: number };
export type Destinatario = { nome: string; documento: string; ie: string; indicadorIe: number; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string; telefone: string; email: string };
export type DadosNota = {
  dest: Destinatario; itens: ItemNota[]; frete: { modalidade: number; valor: number }; pagamento: string; info: string;
  volumes: { quantidade: number; especie: string; pesoBruto: number | null; pesoLiquido: number | null } | null;
};

export function validarNota(d: DadosNota, c: ConfigNfe): string[] {
  const e: string[] = [];
  const doc = soDigitos(d.dest.documento);
  if (d.dest.nome.trim().length < 2) e.push("Falta o nome ou razão social do cliente.");
  if (doc.length !== 14 && doc.length !== 11) e.push("O CNPJ (14 números) ou CPF (11 números) do cliente está incompleto.");
  if (d.dest.indicadorIe === 1 && !soDigitos(d.dest.ie) && !/^ISENTO$/i.test(d.dest.ie.trim())) e.push("Cliente contribuinte precisa da inscrição estadual (ou escolha outra opção em \"Inscrição estadual\").");
  if (soDigitos(d.dest.cep).length !== 8) e.push("O CEP do cliente precisa ter 8 números.");
  if (!d.dest.logradouro.trim() || !d.dest.numero.trim() || !d.dest.bairro.trim() || !d.dest.cidade.trim()) e.push("Complete o endereço do cliente (rua, número, bairro e cidade).");
  if (!UFS.includes(d.dest.uf)) e.push("Escolha o estado (UF) do cliente.");
  if (!d.itens.length) e.push("A nota precisa de pelo menos um produto.");
  d.itens.forEach((i, k) => {
    if (soDigitos(i.ncm).length !== 8) e.push(`Item ${k + 1} (${i.descricao}): o NCM precisa ter 8 números.`);
    if (!/^\d{4}$/.test(i.cfop)) e.push(`Item ${k + 1}: CFOP inválido.`);
    if (!(i.quantidade > 0) || !(i.preco > 0)) e.push(`Item ${k + 1} (${i.descricao}): quantidade e preço precisam ser maiores que zero.`);
  });
  for (const p of pendenciasConfig(c)) e.push(`Falta configurar ${p} (Notas fiscais → Configurar emissão).`);
  return e;
}

/** Data e hora de Brasília no formato da NF-e (aaaa-mm-ddThh:mm:ss-03:00). */
function agoraBrasilia() {
  return new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 19) + "-03:00";
}

export function montarPayload(d: DadosNota, c: ConfigNfe) {
  const doc = soDigitos(d.dest.documento);
  const dentro = d.dest.uf === c.nfeUf;
  const produtos = r2(d.itens.reduce((s, i) => s + r2(i.quantidade * i.preco), 0));
  const frete = d.frete.modalidade === 9 ? 0 : r2(Math.max(0, d.frete.valor));
  // o frete é rateado nos itens (a soma dos itens tem que dar o total)
  let resto = frete;
  const credito = Number(c.nfeCreditoPct.replace(",", ".")) || 0;
  const items = d.itens.map((i, k) => {
    const bruto = r2(i.quantidade * i.preco);
    const fItem = k === d.itens.length - 1 ? r2(resto) : r2(produtos ? (frete * bruto) / produtos : 0);
    resto = r2(resto - fItem);
    return {
      numero_item: k + 1,
      codigo_produto: i.codigo || String(k + 1),
      descricao: i.descricao.slice(0, 120),
      cfop: i.cfop,
      codigo_ncm: soDigitos(i.ncm),
      ...(soDigitos(i.cest).length === 7 ? { cest: soDigitos(i.cest) } : {}),
      unidade_comercial: i.unidade || "UN",
      quantidade_comercial: i.quantidade,
      valor_unitario_comercial: i.preco,
      unidade_tributavel: i.unidade || "UN",
      quantidade_tributavel: i.quantidade,
      valor_unitario_tributavel: i.preco,
      valor_bruto: bruto,
      ...(fItem > 0 ? { valor_frete: fItem } : {}),
      codigo_barras_comercial: "SEM GTIN",
      codigo_barras_tributavel: "SEM GTIN",
      inclui_no_total: 1,
      icms_origem: i.origem,
      icms_situacao_tributaria: c.nfeCsosn,
      ...(c.nfeCsosn === "101" ? { icms_aliquota_credito_simples: credito, icms_valor_credito_simples: r2((bruto * credito) / 100) } : {}),
      pis_situacao_tributaria: c.nfePisCofins,
      cofins_situacao_tributaria: c.nfePisCofins,
    };
  });
  const total = r2(produtos + frete);
  const v = d.volumes;
  return {
    natureza_operacao: c.nfeNatureza,
    data_emissao: agoraBrasilia(),
    tipo_documento: 1,
    finalidade_emissao: 1,
    local_destino: dentro ? 1 : 2,
    consumidor_final: d.dest.indicadorIe === 9 ? 1 : 0,
    presenca_comprador: 9,
    cnpj_emitente: soDigitos(c.nfeCnpj),
    nome_destinatario: d.dest.nome.trim().slice(0, 60),
    ...(doc.length === 14 ? { cnpj_destinatario: doc } : { cpf_destinatario: doc }),
    indicador_inscricao_estadual_destinatario: d.dest.indicadorIe,
    ...(d.dest.indicadorIe === 1 ? { inscricao_estadual_destinatario: /^ISENTO$/i.test(d.dest.ie.trim()) ? "ISENTO" : soDigitos(d.dest.ie) } : {}),
    logradouro_destinatario: d.dest.logradouro.trim().slice(0, 60),
    numero_destinatario: d.dest.numero.trim().slice(0, 60),
    ...(d.dest.complemento.trim() ? { complemento_destinatario: d.dest.complemento.trim().slice(0, 60) } : {}),
    bairro_destinatario: d.dest.bairro.trim().slice(0, 60),
    municipio_destinatario: d.dest.cidade.trim(),
    uf_destinatario: d.dest.uf,
    cep_destinatario: soDigitos(d.dest.cep),
    pais_destinatario: "Brasil",
    ...(soDigitos(d.dest.telefone).length >= 10 ? { telefone_destinatario: soDigitos(d.dest.telefone) } : {}),
    ...(/^\S+@\S+\.\S+$/.test(d.dest.email.trim()) ? { email_destinatario: d.dest.email.trim() } : {}),
    modalidade_frete: d.frete.modalidade,
    valor_frete: frete,
    valor_seguro: 0,
    valor_produtos: produtos,
    valor_total: total,
    items,
    formas_pagamento: [{ forma_pagamento: d.pagamento, valor_pagamento: d.pagamento === "90" ? 0 : total }],
    ...(v && v.quantidade > 0 ? { volumes: [{ quantidade: v.quantidade, especie: v.especie || "Caixa", ...(v.pesoBruto ? { peso_bruto: v.pesoBruto } : {}), ...(v.pesoLiquido ? { peso_liquido: v.pesoLiquido } : {}) }] } : {}),
    ...(d.info.trim() ? { informacoes_adicionais_contribuinte: d.info.trim().slice(0, 2000) } : {}),
  };
}

/** Texto padrão das informações complementares (Simples Nacional + crédito do 101 + pedido). */
export function infoPadrao(c: ConfigNfe, pedido: { numero: number; representante: string }, produtos: number) {
  const partes = [c.nfeInfo];
  const credito = Number(c.nfeCreditoPct.replace(",", ".")) || 0;
  if (c.nfeCsosn === "101" && credito > 0) partes.push(`Permite o aproveitamento do crédito de ICMS no valor de ${r2((produtos * credito) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}, correspondente à alíquota de ${credito.toLocaleString("pt-BR")}%, nos termos do art. 23 da LC 123/2006.`);
  partes.push(`Pedido ${pedido.numero} · Representante: ${pedido.representante}.`);
  return partes.filter(Boolean).join(" ");
}

// ───────── Conversa com a Focus NFe ─────────
type RespostaFocus = {
  status?: string; status_sefaz?: string; mensagem_sefaz?: string; mensagem?: string; codigo?: string;
  numero?: string | number; serie?: string | number; chave_nfe?: string; caminho_danfe?: string; caminho_xml_nota_fiscal?: string;
  erros?: { codigo?: string; mensagem?: string; campo?: string }[];
};

async function chamar(amb: Ambiente, token: string, metodo: string, caminho: string, corpo?: unknown): Promise<{ http: number; j: RespostaFocus }> {
  const r = await fetch(`${hostDo(amb)}/v2${caminho}`, {
    method: metodo, cache: "no-store", signal: AbortSignal.timeout(25000),
    headers: { Authorization: "Basic " + Buffer.from(`${token}:`).toString("base64"), ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const txt = await r.text();
  let j: RespostaFocus = {};
  try { j = JSON.parse(txt); } catch { j = { mensagem: r.status === 401 ? "A emissora recusou a senha (token). Confira em Notas fiscais → Configurar emissão." : txt.slice(0, 300) }; }
  return { http: r.status, j };
}

const textoErro = (j: RespostaFocus) =>
  [j.mensagem_sefaz, j.mensagem, ...(j.erros ?? []).map((e) => [e.mensagem, e.campo ? `(campo ${e.campo})` : ""].filter(Boolean).join(" "))].filter(Boolean).join(" · ") || "A emissora não explicou o erro.";

/** Cria a nota no banco e manda para a emissora. Espera alguns segundos pela SEFAZ. */
export async function emitirNota(pedidoId: number, d: DadosNota, usuario: string, base: string) {
  const c = await lerConfigNfe();
  const amb = (c.nfeAmbiente === "producao" ? "producao" : "homologacao") as Ambiente;
  const ja = await db.notaFiscal.findFirst({ where: { pedidoId, ambiente: amb, status: { in: ["processando", "autorizado"] } } });
  if (ja && amb === "producao") return { erro: `Este pedido já tem a nota ${ja.numero || "em processamento"} (${STATUS_NFE[ja.status]}). Cancele antes de emitir outra.` };
  const corpo = montarPayload(d, c);
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: pedidoId }, select: { numero: true } });
  const ref = `rga-${p.numero}-${Date.now().toString(36)}`;
  const nota = await db.notaFiscal.create({ data: {
    ref, pedidoId, ambiente: amb, status: "processando", destinatario: d.dest.nome.trim(), documento: soDigitos(d.dest.documento),
    valorProdutos: corpo.valor_produtos, valorTotal: corpo.valor_total, requisicao: JSON.stringify(corpo), por: usuario,
  } });
  await auditar(usuario, "emitiu NF-e", `pedido #${p.numero} · ${nomeAmbiente(amb)}`);
  let resp;
  try {
    resp = await chamar(amb, tokenDo(c, amb), "POST", `/nfe?ref=${encodeURIComponent(ref)}`, corpo);
  } catch {
    await db.notaFiscal.update({ where: { id: nota.id }, data: { mensagem: "Sem resposta da emissora. Clique em Conferir daqui a pouco." } });
    return { notaId: nota.id };
  }
  if (resp.http >= 400 && resp.j.status !== "processando_autorizacao") {
    await db.notaFiscal.update({ where: { id: nota.id }, data: { status: "erro", mensagem: textoErro(resp.j) } });
    return { notaId: nota.id };
  }
  // a SEFAZ costuma responder em poucos segundos
  for (let t = 0; t < 4; t++) {
    await new Promise((ok) => setTimeout(ok, t === 0 ? 1500 : 2500));
    const n = await conferirNota(nota.id, usuario, base);
    if (n && n.status !== "processando") break;
  }
  return { notaId: nota.id };
}

/** Pergunta à emissora como está a nota e, se autorizou, guarda os arquivos e fatura o pedido. */
export async function conferirNota(notaId: number, usuario: string, base: string) {
  const n = await db.notaFiscal.findUnique({ where: { id: notaId } });
  if (!n || n.status !== "processando") return n;
  const c = await lerConfigNfe();
  const amb = n.ambiente as Ambiente;
  let r;
  try { r = await chamar(amb, tokenDo(c, amb), "GET", `/nfe/${encodeURIComponent(n.ref)}`); } catch { return n; }
  const j = r.j;
  if (j.status === "autorizado") {
    const atual = await db.notaFiscal.update({ where: { id: n.id }, data: {
      status: "autorizado", numero: String(j.numero ?? ""), serie: String(j.serie ?? ""), chave: soDigitos(j.chave_nfe),
      caminhoDanfe: j.caminho_danfe ?? null, caminhoXml: j.caminho_xml_nota_fiscal ?? null, mensagem: j.mensagem_sefaz ?? null,
    } });
    if (amb === "producao" && atual.pedidoId) await faturarPedido(atual, usuario, base);
    return atual;
  }
  if (j.status === "erro_autorizacao" || j.status === "denegado" || (r.http >= 400 && r.http !== 404)) {
    return db.notaFiscal.update({ where: { id: n.id }, data: { status: "erro", mensagem: textoErro(j) } });
  }
  return n;
}

/** Baixa um arquivo da nota (PDF ou XML) na emissora. */
export async function baixarArquivo(n: { ambiente: string; caminhoDanfe: string | null; caminhoXml: string | null }, tipo: "pdf" | "xml") {
  const cam = tipo === "pdf" ? n.caminhoDanfe : n.caminhoXml;
  if (!cam) return null;
  const amb = n.ambiente as Ambiente;
  const url = /^https?:\/\//.test(cam) ? cam : `${hostDo(amb)}${cam.startsWith("/") ? "" : "/"}${cam}`;
  const c = await lerConfigNfe();
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(25000), headers: { Authorization: "Basic " + Buffer.from(`${tokenDo(c, amb)}:`).toString("base64") } });
  if (!r.ok) return null;
  return new Uint8Array(await r.arrayBuffer());
}

/** Nota de produção autorizada: PDF/XML no pedido (o representante vê), pedido faturado e comissão sobre a nota. */
async function faturarPedido(n: { id: number; pedidoId: number | null; numero: string; chave: string; ambiente: string; caminhoDanfe: string | null; caminhoXml: string | null }, usuario: string, base: string) {
  if (!n.pedidoId) return;
  const [pdf, xml] = await Promise.all([baixarArquivo(n, "pdf"), baixarArquivo(n, "xml")]);
  const arquivos: File[] = [];
  if (pdf) arquivos.push(new File([pdf], `NF-${n.numero}.pdf`, { type: "application/pdf" }));
  if (xml) arquivos.push(new File([xml], `NF-${n.numero}.xml`, { type: "application/xml" }));
  if (arquivos.length) {
    const r = await anexarNota(n.pedidoId, arquivos, { numero: n.numero, chave: n.chave, avisar: true }, usuario, base);
    if ("erro" in r) await db.repPedidoEvento.create({ data: { pedidoId: n.pedidoId, status: "faturado", por: usuario, nota: `NF-e ${n.numero} autorizada, mas os arquivos não entraram: ${r.erro}` } });
  } else {
    const p = await db.repPedido.findUniqueOrThrow({ where: { id: n.pedidoId } });
    if (["recebido", "em_analise", "aprovado", "em_producao"].includes(p.status)) await mudarStatus(n.pedidoId, "faturado", usuario, { nota: `NF-e ${n.numero} autorizada (arquivos ainda não baixados)` });
  }
  await db.repPedido.update({ where: { id: n.pedidoId }, data: { notaFiscal: n.numero } });
  await recalcularComissao(n.pedidoId);
}

/** Comissão = % do pedido × valor das notas de produção autorizadas (ou do pedido, enquanto não há nota). */
export async function recalcularComissao(pedidoId: number) {
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: pedidoId } });
  const s = await db.notaFiscal.aggregate({ where: { pedidoId, ambiente: "producao", status: "autorizado" }, _sum: { valorProdutos: true }, _count: true });
  const faturado = s._count ? r2(s._sum.valorProdutos ?? 0) : null;
  const baseCom = faturado ?? p.total;
  await db.repPedido.update({ where: { id: pedidoId }, data: { valorFaturado: faturado, ...(p.comissaoStatus === "paga" ? {} : { comissaoValor: r2((baseCom * p.comissaoPct) / 100) }) } });
}
export const baseDaComissao = (p: { valorFaturado: number | null; total: number }) => p.valorFaturado ?? p.total;

/** Cancela a nota na SEFAZ (até 24 h depois de autorizada, na maioria dos estados). */
export async function cancelarNota(notaId: number, justificativa: string, usuario: string): Promise<{ ok: true } | { erro: string }> {
  const n = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { pedido: true } });
  if (!n) return { erro: "Nota não encontrada." };
  if (n.status !== "autorizado") return { erro: "Só nota autorizada pode ser cancelada." };
  const just = justificativa.trim();
  if (just.length < 15 || just.length > 255) return { erro: "Escreva o motivo do cancelamento com 15 a 255 letras." };
  const c = await lerConfigNfe();
  const amb = n.ambiente as Ambiente;
  let r;
  try { r = await chamar(amb, tokenDo(c, amb), "DELETE", `/nfe/${encodeURIComponent(n.ref)}`, { justificativa: just }); } catch { return { erro: "A emissora não respondeu. Tente de novo." }; }
  if (r.j.status !== "cancelado") return { erro: textoErro(r.j) };
  await db.notaFiscal.update({ where: { id: n.id }, data: { status: "cancelado", justificativa: just, canceladaEm: new Date(), mensagem: r.j.mensagem_sefaz ?? null } });
  await auditar(usuario, "cancelou NF-e", `${n.numero} · pedido #${n.pedido?.numero ?? "-"}`);
  if (amb === "producao" && n.pedidoId && n.pedido) {
    // tira os arquivos da nota cancelada da Área do representante
    if (n.chave) await db.repPedidoNota.deleteMany({ where: { pedidoId: n.pedidoId, chave: n.chave } });
    const outras = await db.notaFiscal.count({ where: { pedidoId: n.pedidoId, ambiente: "producao", status: "autorizado" } });
    if (!outras) {
      await db.repPedido.update({ where: { id: n.pedidoId }, data: { notaFiscal: null } });
      if (n.pedido.status === "faturado") await mudarStatus(n.pedidoId, "aprovado", usuario, { nota: `NF-e ${n.numero} cancelada: ${just}` });
      else await db.repPedidoEvento.create({ data: { pedidoId: n.pedidoId, status: n.pedido.status, por: usuario, nota: `NF-e ${n.numero} cancelada: ${just}` } });
      const p = await db.repPedido.findUniqueOrThrow({ where: { id: n.pedidoId } });
      await db.repPedido.update({ where: { id: n.pedidoId }, data: { comissaoStatus: comissaoPara(p.status, p.comissaoStatus) } });
    } else {
      await db.repPedidoEvento.create({ data: { pedidoId: n.pedidoId, status: n.pedido.status, por: usuario, nota: `NF-e ${n.numero} cancelada: ${just}` } });
    }
    await recalcularComissao(n.pedidoId);
  }
  return { ok: true };
}
