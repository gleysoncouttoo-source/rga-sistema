// Nota fiscal do pedido do representante: arquivos (PDF da DANFE e XML) guardados no banco.
// A R.G.A anexa no pedido; só o representante do pedido (ou quem tem o módulo Representantes) baixa.
import "server-only";
import { db } from "./db";
import { mudarStatus } from "./repPedidos";
import { auditar } from "./auth";
import { enviarEmailRep, htmlEmail, escHtml } from "./repEmail";

export const NOTA_MAX_BYTES = 4 * 1024 * 1024;
export const NOTA_MAX_ARQUIVOS = 10;
/** Ao anexar a nota, o pedido que ainda não foi faturado passa para "Faturado". */
const ANTES_DE_FATURAR = ["recebido", "em_analise", "aprovado", "em_producao"];

const soDigitos = (s: string) => s.replace(/\D+/g, "");

/** Número e chave de acesso tirados do XML da NF-e (nfeProc ou NFe). Só leitura de texto, sem interpretar o XML. */
export function dadosXmlNfe(xml: string) {
  const chave = /<infNFe\b[^>]*\bId\s*=\s*["']NFe(\d{44})["']/.exec(xml)?.[1] ?? /<chNFe>\s*(\d{44})\s*<\/chNFe>/.exec(xml)?.[1] ?? "";
  const n = /<ide\b[^>]*>[\s\S]*?<nNF>\s*(\d{1,9})\s*<\/nNF>/.exec(xml)?.[1] ?? "";
  return { chave, numero: n ? String(Number(n)) : "" };
}

export function formatarChave(c: string) { return c.replace(/(\d{4})(?=\d)/g, "$1 "); }

type Resultado = { erro: string } | { ok: true; mudouStatus: boolean; avisou: boolean; numero: string };

/** Confere e grava os arquivos enviados no pedido. Devolve o erro (nada é gravado) ou o resultado. */
export async function anexarNota(pedidoId: number, arquivos: File[], campos: { numero: string; chave: string; avisar: boolean }, usuario: string, base: string): Promise<Resultado> {
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: pedidoId }, include: { representante: true, _count: { select: { notas: true } } } });
  const lista = arquivos.filter((f) => f && f.size > 0);
  if (!lista.length) return { erro: "Escolha o PDF e/ou o XML da nota fiscal." };
  if (p._count.notas + lista.length > NOTA_MAX_ARQUIVOS) return { erro: `Este pedido já tem arquivos demais (máximo ${NOTA_MAX_ARQUIVOS}). Exclua algum antes.` };
  let numero = soDigitos(campos.numero), chave = soDigitos(campos.chave);
  if (numero.length > 9) return { erro: "Número da nota inválido (até 9 números)." };
  if (chave && chave.length !== 44) return { erro: `A chave de acesso tem 44 números (essa tem ${chave.length}). Confira ou deixe em branco.` };
  const prontos: { tipo: "pdf" | "xml"; nome: string; dados: Uint8Array<ArrayBuffer> }[] = [];
  for (const f of lista) {
    const nome = (f.name || "nota").slice(0, 150);
    if (f.size > NOTA_MAX_BYTES) return { erro: `O arquivo "${nome}" passa de 4 MB.` };
    const ext = /\.(\w+)$/.exec(nome)?.[1]?.toLowerCase();
    if (ext !== "pdf" && ext !== "xml") return { erro: "Envie só o PDF (DANFE) ou o XML da nota fiscal." };
    const dados = new Uint8Array(await f.arrayBuffer());
    if (ext === "pdf" && Buffer.from(dados.subarray(0, 5)).toString("latin1") !== "%PDF-") return { erro: `O arquivo "${nome}" não é um PDF válido.` };
    if (ext === "xml") {
      const txt = Buffer.from(dados).toString("utf8");
      if (!/^﻿?\s*</.test(txt) || !/infNFe|chNFe/.test(txt)) return { erro: `O arquivo "${nome}" não parece o XML de uma NF-e.` };
      const d = dadosXmlNfe(txt);
      numero ||= d.numero; chave ||= d.chave;
    }
    prontos.push({ tipo: ext, nome, dados });
  }
  await db.$transaction([
    ...prontos.map((a) => db.repPedidoNota.create({ data: { pedidoId, tipo: a.tipo, nome: a.nome, tamanho: a.dados.length, dados: a.dados, numero, chave, por: usuario } })),
    // os outros arquivos do pedido sem número/chave herdam os de agora; o número também vai para o campo "Nota fiscal" do pedido
    ...(numero ? [db.repPedidoNota.updateMany({ where: { pedidoId, numero: "" }, data: { numero } })] : []),
    ...(chave ? [db.repPedidoNota.updateMany({ where: { pedidoId, chave: "" }, data: { chave } })] : []),
    ...(numero && !p.notaFiscal ? [db.repPedido.update({ where: { id: pedidoId }, data: { notaFiscal: numero } })] : []),
  ]);
  const texto = `Nota fiscal anexada${numero ? ` (nº ${numero})` : ""}: ${prontos.map((a) => a.tipo.toUpperCase()).join(" + ")}`;
  const mudouStatus = ANTES_DE_FATURAR.includes(p.status);
  if (mudouStatus) await mudarStatus(pedidoId, "faturado", usuario, { nota: texto });
  else await db.repPedidoEvento.create({ data: { pedidoId, status: p.status, por: usuario, nota: texto } });
  await auditar(usuario, "anexou nota fiscal em pedido de representante", `#${p.numero}${numero ? ` NF ${numero}` : ""}`);
  let avisou = false;
  const r = p.representante;
  if (campos.avisar && r.email) {
    const link = `${base}/rep/pedidos/${p.numero}`;
    const nf = numero ? ` nº ${numero}` : "";
    avisou = await enviarEmailRep(r.email, `R.G.A · Nota fiscal do pedido #${p.numero}`,
      `Olá, ${r.nome}.\n\nA nota fiscal${nf} do pedido #${p.numero} (cliente: ${p.clienteNome}) já está disponível na Área do representante.\n\nPara ver e baixar: ${link}\n\nR.G.A`,
      htmlEmail(`Nota fiscal do pedido #${p.numero}`, [`Olá, ${escHtml(r.nome)}.`, `A nota fiscal${escHtml(nf)} do pedido <b>#${p.numero}</b> (cliente: ${escHtml(p.clienteNome)}) já está disponível na Área do representante.`], { texto: "Ver e baixar a nota", url: link }));
  }
  return { ok: true, mudouStatus, avisou, numero };
}

export async function excluirNota(notaId: number, usuario: string) {
  const n = await db.repPedidoNota.findUnique({ where: { id: notaId }, select: { id: true, nome: true, pedidoId: true, pedido: { select: { numero: true, status: true } } } });
  if (!n) return null;
  await db.repPedidoNota.delete({ where: { id: n.id } });
  await db.repPedidoEvento.create({ data: { pedidoId: n.pedidoId, status: n.pedido.status, por: usuario, nota: `Arquivo da nota excluído: ${n.nome}` } });
  await auditar(usuario, "excluiu arquivo de nota fiscal de pedido de representante", `#${n.pedido.numero}: ${n.nome}`);
  return n.pedido.numero;
}

/** Lista para mostrar (sem os bytes). */
export function notasDoPedido(pedidoId: number) {
  return db.repPedidoNota.findMany({ where: { pedidoId }, orderBy: { id: "asc" }, select: { id: true, tipo: true, nome: true, tamanho: true, numero: true, chave: true, criadoEm: true } });
}
export type NotaLista = Awaited<ReturnType<typeof notasDoPedido>>;
