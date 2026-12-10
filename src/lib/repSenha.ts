// "Esqueci minha senha" da Área do representante: link + código de 6 números por e-mail, vale 30 minutos e uma vez só.
import "server-only";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { enviarEmailRep, enviarEmailRepDetalhe, registrarEmailRep, htmlEmail, escHtml } from "./repEmail";

const MINUTOS = 30;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Só conta liberada recebe. Responde sempre igual para não revelar quem tem cadastro. */
const ASSUNTO = "R.G.A · Criar senha nova";

export async function pedirRedefinicao(emailDigitado: string, base: string): Promise<"ok" | "espera" | "falhou"> {
  return (await pedirRedefinicaoDetalhe(emailDigitado, base)).r;
}

export async function pedirRedefinicaoDetalhe(emailDigitado: string, base: string): Promise<{ r: "ok" | "espera" | "falhou"; motivo: string }> {
  const email = emailDigitado.trim().toLowerCase().replace(/\s+/g, "");
  const r = await db.representante.findUnique({ where: { email } });
  const nao = async (motivo: string) => { await registrarEmailRep(email, ASSUNTO, false, null, motivo); return { r: "ok" as const, motivo }; };
  if (!r) return nao("Não mandou: nenhum cadastro com este e-mail");
  if (r.status !== "ativo") return nao(`Não mandou: conta ${r.status === "pendente" ? "esperando aprovação" : r.status}`);
  // no máximo 1 e-mail por minuto para a mesma conta
  if (r.resetExpira && r.resetExpira.getTime() - (MINUTOS - 1) * 60_000 > Date.now()) {
    await registrarEmailRep(email, ASSUNTO, false, null, "Não mandou de novo: já tinha mandado há menos de 1 minuto");
    return { r: "espera", motivo: "já tinha mandado há menos de 1 minuto" };
  }
  const token = randomBytes(24).toString("hex");
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.representante.update({ where: { id: r.id }, data: { resetToken: sha(token), resetCodigo: sha(`${r.id}:${codigo}`), resetExpira: new Date(Date.now() + MINUTOS * 60_000), resetTentativas: 0 } });
  const link = `${base}/rep/redefinir?t=${token}`;
  const primeiro = r.nome.split(" ")[0];
  const texto = `Olá, ${primeiro}!\n\nPara criar uma senha nova na Área do representante R.G.A, abra o link:\n${link}\n\nOu use o código ${codigo} na tela "Esqueci minha senha".\nVale por ${MINUTOS} minutos. Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`;
  const html = htmlEmail("Criar senha nova", [
    `Olá, ${escHtml(primeiro)}! Recebemos um pedido para criar uma senha nova para <b>${escHtml(email)}</b> na Área do representante R.G.A.`,
    `Toque no botão abaixo ou use o código <b style="font-size:20px;letter-spacing:3px">${codigo}</b>.`,
  ], { texto: "Criar senha nova", url: link }, `Vale por ${MINUTOS} minutos e só uma vez. Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`);
  const foi = await enviarEmailRepDetalhe(email, ASSUNTO, texto, html);
  return foi.ok ? { r: "ok", motivo: `Mandado (${foi.via})` } : { r: "falhou", motivo: foi.detalhe ?? "nenhum jeito de mandar configurado" };
}

/** Confere o link (token) ou o e-mail + código. Devolve o id do representante ou uma mensagem de erro. */
export async function conferirRedefinicao(p: { token?: string; email?: string; codigo?: string }): Promise<number | string> {
  const vencido = "Este link ou código venceu ou já foi usado. Peça outro em \"Esqueci minha senha\".";
  if (p.token) {
    const r = await db.representante.findFirst({ where: { resetToken: sha(p.token) } });
    if (!r || !r.resetExpira || r.resetExpira < new Date() || r.status !== "ativo") return vencido;
    return r.id;
  }
  const email = (p.email ?? "").trim().toLowerCase();
  const codigo = (p.codigo ?? "").replace(/\D/g, "");
  const r = email ? await db.representante.findUnique({ where: { email } }) : null;
  if (!r || !r.resetCodigo || !r.resetExpira || r.resetExpira < new Date() || r.status !== "ativo") return vencido;
  if (r.resetTentativas >= 5) return "Muitas tentativas com o código. Peça outro em \"Esqueci minha senha\".";
  if (!igual(sha(`${r.id}:${codigo}`), r.resetCodigo)) {
    await db.representante.update({ where: { id: r.id }, data: { resetTentativas: { increment: 1 } } });
    return "Código incorreto. Confira o código do e-mail.";
  }
  return r.id;
}

export async function gravarSenhaNova(id: number, nova: string) {
  await db.representante.update({
    where: { id },
    data: { senhaHash: await bcrypt.hash(nova, 10), trocarSenha: false, resetToken: null, resetCodigo: null, resetExpira: null, resetTentativas: 0, tentativas: 0, bloqueadoAte: null },
  });
  await db.repSessao.deleteMany({ where: { representanteId: id } });
}

/** Aviso por e-mail quando a R.G.A libera o cadastro. */
export async function avisarLiberado(r: { nome: string; email: string }, base: string) {
  const primeiro = r.nome.split(" ")[0];
  const link = `${base}/rep/entrar`;
  return enviarEmailRep(r.email, "R.G.A · Seu acesso foi liberado",
    `Olá, ${primeiro}! Seu acesso à Área do representante R.G.A foi liberado. Entre em ${link} com seu e-mail e a senha que você criou no cadastro.`,
    htmlEmail("Seu acesso foi liberado", [
      `Olá, ${escHtml(primeiro)}! Seu acesso à Área do representante R.G.A foi liberado.`,
      `Entre com o e-mail <b>${escHtml(r.email)}</b> e a senha que você criou no cadastro. Lá você vê o catálogo com preços, faz pedidos e acompanha suas comissões.`,
    ], { texto: "Entrar na Área do representante", url: link }, "Esqueceu a senha? Na tela de entrar, toque em \"Esqueci minha senha\"."));
}
