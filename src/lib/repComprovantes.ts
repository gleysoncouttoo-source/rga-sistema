// Comprovantes de pagamento de comissão dos representantes (foto ou PDF guardados no banco).
// A R.G.A anexa (aba Representantes → Comissões); cada representante vê e baixa só os seus em /rep/comissoes.
import "server-only";
import { db } from "./db";
import { auditar } from "./auth";
import { brl, dataDia } from "./formato";
import { enviarEmailRep, htmlEmail, escHtml } from "./repEmail";

const MAX = 4 * 1024 * 1024;

/** Lê o arquivo que o ComprovanteInput manda (data URL em "arq" + nome em "arqNome"). */
export function lerArquivo(form: FormData): { erro: string } | { nome: string; tipo: string; dados: Uint8Array<ArrayBuffer> } | null {
  const arq = String(form.get("arq") || "");
  if (!arq) return null;
  const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/.exec(arq);
  if (!m) return { erro: "Use foto (JPG, PNG) ou PDF." };
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > MAX) return { erro: "Arquivo maior que 4 MB." };
  if (m[1] === "application/pdf" && buf.subarray(0, 5).toString("latin1") !== "%PDF-") return { erro: "Esse PDF não abriu. Escolha de novo." };
  const dados = new Uint8Array(buf.length); dados.set(buf);
  const ext = m[1] === "application/pdf" ? "pdf" : "jpg";
  const nome = (String(form.get("arqNome") || "") || `comprovante.${ext}`).replace(/[\\/]+/g, "_").slice(0, 150);
  return { nome, tipo: m[1], dados };
}

export async function anexarComprovante(p: {
  representanteId: number; pagoEm: Date; valor: number | null; descricao: string;
  arquivo: { nome: string; tipo: string; dados: Uint8Array<ArrayBuffer> }; avisar: boolean; usuario: string; base: string;
}) {
  const r = await db.representante.findUniqueOrThrow({ where: { id: p.representanteId } });
  const c = await db.repComprovante.create({ data: {
    representanteId: r.id, pagoEm: p.pagoEm, valor: p.valor, descricao: p.descricao.slice(0, 250),
    nome: p.arquivo.nome, tipo: p.arquivo.tipo, tamanho: p.arquivo.dados.length, dados: p.arquivo.dados, por: p.usuario,
  } });
  await auditar(p.usuario, "anexou comprovante de pagamento de representante", `${r.nome}${p.valor != null ? ` · ${brl(p.valor)}` : ""} · ${dataDia(p.pagoEm)}`);
  let avisou = false;
  if (p.avisar && r.email) {
    const link = `${p.base}/rep/comissoes`;
    const valor = p.valor != null ? ` de ${brl(p.valor)}` : "";
    avisou = await enviarEmailRep(r.email, "R.G.A · Comprovante de pagamento da sua comissão",
      `Olá, ${r.nome}.\n\nO comprovante do pagamento${valor} feito em ${dataDia(p.pagoEm)}${p.descricao ? ` (${p.descricao})` : ""} já está na Área do representante, em Comissões.\n\nPara ver e baixar: ${link}\n\nR.G.A`,
      htmlEmail("Comprovante de pagamento", [
        `Olá, ${escHtml(r.nome)}.`,
        `O comprovante do pagamento${escHtml(valor)} feito em <b>${dataDia(p.pagoEm)}</b>${p.descricao ? ` (${escHtml(p.descricao)})` : ""} já está na Área do representante, em Comissões.`,
      ], { texto: "Ver e baixar o comprovante", url: link }));
  }
  return { id: c.id, avisou, nome: r.nome };
}

export async function excluirComprovante(id: number, usuario: string) {
  const c = await db.repComprovante.findUnique({ where: { id }, select: { id: true, nome: true, pagoEm: true, representante: { select: { nome: true } } } });
  if (!c) return false;
  await db.repComprovante.delete({ where: { id } });
  await auditar(usuario, "excluiu comprovante de pagamento de representante", `${c.representante.nome} · ${dataDia(c.pagoEm)} · ${c.nome}`);
  return true;
}

/** Lista sem os bytes. */
export function comprovantes(where: { representanteId?: number } = {}, take = 200) {
  return db.repComprovante.findMany({
    where, orderBy: [{ pagoEm: "desc" }, { id: "desc" }], take,
    select: { id: true, pagoEm: true, valor: true, descricao: true, nome: true, tipo: true, tamanho: true, criadoEm: true, representante: { select: { id: true, nome: true } } },
  });
}
export type ComprovanteLista = Awaited<ReturnType<typeof comprovantes>>;
