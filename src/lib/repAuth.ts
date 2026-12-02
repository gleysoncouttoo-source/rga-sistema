// Login dos representantes (separado do login do sistema): cookie próprio, 30 dias.
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db, comoOperador } from "./db";

const COOKIE = "rga_rep";
const DIAS = 30;

/** Senhas vindas do PHP do site ($2y$) são bcrypt iguais ao $2b$. */
export const hashCompativel = (h: string) => h.replace(/^\$2y\$/, "$2b$");

export async function entrarRep(email: string, senha: string): Promise<string | { trocarSenha: boolean }> {
  const r = await db.representante.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!r) return "E-mail ou senha incorretos.";
  if (r.bloqueadoAte && r.bloqueadoAte > new Date()) return "Muitas tentativas. Aguarde 15 minutos e tente de novo.";
  const ok = await bcrypt.compare(senha, hashCompativel(r.senhaHash));
  if (!ok) {
    const t = r.tentativas + 1;
    await db.representante.update({ where: { id: r.id }, data: { tentativas: t >= 6 ? 0 : t, bloqueadoAte: t >= 6 ? new Date(Date.now() + 15 * 60_000) : null } });
    return "E-mail ou senha incorretos.";
  }
  if (r.status === "pendente") return "Seu cadastro ainda está em análise. Você recebe o acesso quando a R.G.A aprovar.";
  if (r.status !== "ativo") return "Este acesso não está liberado. Fale com a R.G.A.";
  await db.representante.update({ where: { id: r.id }, data: { tentativas: 0, bloqueadoAte: null, ultimoAcesso: new Date() } });
  const id = randomBytes(32).toString("hex");
  const expiraEm = new Date(Date.now() + DIAS * 86_400_000);
  await db.repSessao.create({ data: { id, representanteId: r.id, expiraEm } });
  (await cookies()).set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", expires: expiraEm, path: "/" });
  return { trocarSenha: r.trocarSenha };
}

export async function sairRep() {
  const c = await cookies();
  const id = c.get(COOKIE)?.value;
  if (id) await db.repSessao.deleteMany({ where: { id } });
  c.delete(COOKIE);
}

export async function repAtual() {
  const id = (await cookies()).get(COOKIE)?.value;
  if (!id) return null;
  const s = await db.repSessao.findUnique({ where: { id }, include: { representante: true } });
  if (!s || s.expiraEm < new Date() || s.representante.status !== "ativo") return null;
  const r = s.representante;
  // marca o último acesso no máximo 1 vez por hora
  if (!r.ultimoAcesso || Date.now() - r.ultimoAcesso.getTime() > 3_600_000) await db.representante.update({ where: { id: r.id }, data: { ultimoAcesso: new Date() } }).catch(() => {});
  return r;
}
export type RepAtual = NonNullable<Awaited<ReturnType<typeof repAtual>>>;

export async function exigirRep(): Promise<RepAtual> {
  const r = await repAtual();
  if (!r) redirect("/rep/entrar");
  if (r.trocarSenha) {
    const { headers } = await import("next/headers");
    const caminho = (await headers()).get("x-caminho") || "";
    if (!caminho.startsWith("/rep/conta")) redirect("/rep/conta?trocar=1");
  }
  return r;
}

/** Grava no histórico de alterações com o nome do representante. */
export function comoRep<T>(r: { nome: string }, fn: () => Promise<T>) {
  return comoOperador(`${r.nome} (representante)`, fn);
}
