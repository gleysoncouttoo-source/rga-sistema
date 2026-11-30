// Fotos dos 48 produtos, da planilha "Tabela - Fotos e SKU" (enviada em 30/11/2026), casadas pelo SKU.
// Na primeira publicação desta versão, a foto da planilha entra em todos os 48 (troca a foto antiga do site).
// Depois disso só preenche quem estiver sem foto: nunca troca uma foto escolhida no sistema.
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const pasta = join(dirname(fileURLToPath(import.meta.url)), "fotos");
const VERSAO = "planilha-2026-11-30";
const QUEM = "Planilha Fotos e SKU";

export async function carregarFotos(prisma) {
  // na Vercel, a troca geral só vale na publicação de verdade (main), nunca na prévia de um PR
  const producao = !process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production";
  const marca = await prisma.configuracao.findUnique({ where: { chave: "fotosPlanilhaAplicada" } });
  const trocarTodas = producao && marca?.valor !== VERSAO;

  const log = [];
  let n = 0;
  for (const arq of readdirSync(pasta).filter((a) => a.endsWith(".jpg"))) {
    const codigo = arq.replace(/\.jpg$/, "");
    const foto = "data:image/jpeg;base64," + readFileSync(join(pasta, arq)).toString("base64");
    const where = trocarTodas ? { codigo } : { codigo, OR: [{ foto: null }, { foto: "" }] };
    const itens = await prisma.item.findMany({ where, select: { id: true, nome: true, foto: true } });
    for (const it of itens) {
      if (it.foto === foto) continue;
      await prisma.item.update({ where: { id: it.id }, data: { foto } });
      log.push({ usuario: QUEM, acao: "alterou", tabela: "Item", registroId: String(it.id), registro: it.nome, campo: "foto", antes: it.foto ? "foto antiga" : null, depois: "foto da planilha" });
      n++;
    }
  }
  if (log.length) await prisma.alteracao.createMany({ data: log });
  if (trocarTodas) await prisma.configuracao.upsert({ where: { chave: "fotosPlanilhaAplicada" }, update: { valor: VERSAO }, create: { chave: "fotosPlanilhaAplicada", valor: VERSAO } });
  if (n) console.log(`Fotos da planilha colocadas em ${n} produto(s).`);
}
