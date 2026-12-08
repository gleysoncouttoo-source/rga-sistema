import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { avisar } from "@/lib/notificacoes";
import AreaAtuacao from "@/components/AreaAtuacao";
import { lerAreas, conflitos, textoAreas, veAvisoArea } from "@/lib/repArea";

const t = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

async function cadastrar(form: FormData) {
  "use server";
  const d = {
    nome: t(form, "nome", 120), email: t(form, "email", 190).toLowerCase(), telefone: t(form, "telefone", 40), documento: t(form, "documento", 30),
    empresa: t(form, "empresa", 120), core: t(form, "core", 40), cidade: t(form, "cidade", 80), uf: t(form, "uf", 2).toUpperCase(), regiao: t(form, "regiao", 200),
    areas: JSON.stringify(lerAreas(String(form.get("areas") ?? ""))),
  };
  const senha = String(form.get("senha") ?? "");
  const erro = (m: string) => redirect("/rep/cadastro?erro=" + encodeURIComponent(m));
  if (d.nome.length < 3) erro("Informe seu nome completo.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) erro("Informe um e-mail válido.");
  if (d.telefone.replace(/\D/g, "").length < 10) erro("Informe o WhatsApp com DDD.");
  if (!d.cidade) erro("Informe sua cidade.");
  if (!/^[A-Z]{2}$/.test(d.uf)) erro("Informe a UF (2 letras).");
  if (d.areas === "[]") erro("Escolha pelo menos um estado na área de atuação.");
  if (senha.length < 8) erro("A senha precisa ter pelo menos 8 caracteres.");
  if (!form.get("aceite")) erro("Autorize o uso dos dados para análise do cadastro.");
  if (await db.representante.findUnique({ where: { email: d.email } })) erro("Já existe um cadastro com este e-mail. Use Entrar.");
  const novo = await db.representante.create({ data: { ...d, tipo: "rep", status: "pendente", senhaHash: await bcrypt.hash(senha, 10) } });
  const aviso = { titulo: "Representante pedindo acesso", texto: `${d.nome} · atua em ${textoAreas(lerAreas(d.areas))}`, link: `/representantes/lista/${novo.id}`, tag: `rep-cad-${novo.id}` };
  // gestores para cima também ficam sabendo se outro representante já atua na mesma área
  const reps = await db.representante.findMany({ where: { tipo: "rep", status: { in: ["ativo", "pendente"] } }, select: { id: true, nome: true, status: true, tipo: true, areas: true } });
  const mesma = conflitos(reps).get(novo.id) ?? [];
  if (!mesma.length) await avisar("rep-cadastro", aviso);
  else {
    const usuarios = await db.usuario.findMany({ where: { ativo: true }, select: { id: true, perfil: { select: { nome: true } } } });
    const chefes = usuarios.filter(veAvisoArea).map((x) => x.id);
    const outros = usuarios.filter((x) => !veAvisoArea(x)).map((x) => x.id);
    const quem = mesma.map((c) => `${c.nome.split(" ")[0]} (${c.onde.join(", ")})`).join("; ");
    if (chefes.length) await avisar("rep-cadastro", { ...aviso, texto: `${aviso.texto}. ⚠ Mesma área de: ${quem}` }, { soIds: chefes });
    if (outros.length) await avisar("rep-cadastro", aviso, { soIds: outros });
  }
  redirect("/rep/entrar?ok=1");
}

export default async function CadastroRep({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  return (
    <div className="rep-caixa card" style={{ maxWidth: 640 }}>
      <h1>Pedir cadastro</h1>
      <p className="suave">Preencha seus dados. A R.G.A confere e libera o acesso.</p>
      {erro && <div className="aviso erro">{erro}</div>}
      <form action={cadastrar} className="campos">
        <label>Nome completo<input name="nome" required autoComplete="name" /></label>
        <label>E-mail<input name="email" type="email" required autoComplete="email" /></label>
        <label>WhatsApp com DDD<input name="telefone" required inputMode="tel" autoComplete="tel" /></label>
        <label>CPF ou CNPJ<input name="documento" /></label>
        <label>Empresa (se tiver)<input name="empresa" /></label>
        <label>Registro no CORE (se tiver)<input name="core" /></label>
        <label>Cidade<input name="cidade" required /></label>
        <label>UF<input name="uf" required maxLength={2} style={{ textTransform: "uppercase" }} /></label>
        <AreaAtuacao obrigatorio titulo="Área de atuação (onde você vende)" />
        <label className="inteiro">Observação sobre a área (opcional)<input name="regiao" placeholder="Ex.: Serra fluminense, Região dos Lagos" /></label>
        <label>Senha (mínimo 8 caracteres)<input name="senha" type="password" required minLength={8} autoComplete="new-password" /></label>
        <label className="chk inteiro"><input type="checkbox" name="aceite" required /> Autorizo a R.G.A a usar estes dados para analisar meu cadastro.</label>
        <div className="acoes inteiro"><button className="btn destaque">Enviar cadastro</button><a className="btn sec" href="/rep/entrar">Já tenho acesso</a></div>
      </form>
    </div>
  );
}
