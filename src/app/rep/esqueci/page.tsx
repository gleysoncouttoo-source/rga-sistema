import { redirect } from "next/navigation";
import { pedirRedefinicao } from "@/lib/repSenha";
import { baseUrl } from "@/lib/baseUrl";
import { lerAjustes } from "@/lib/rep";

export const metadata = { title: "Esqueci minha senha | R.G.A" };

async function acaoPedir(form: FormData) {
  "use server";
  const email = String(form.get("email") || "").trim();
  if (!email.includes("@")) redirect("/rep/esqueci?erro=" + encodeURIComponent("Digite o e-mail cadastrado."));
  const r = await pedirRedefinicao(email, await baseUrl());
  if (r === "falhou") redirect("/rep/esqueci?erro=" + encodeURIComponent("Não conseguimos mandar o e-mail agora. Tente de novo em alguns minutos ou fale com a R.G.A no WhatsApp."));
  if (r === "espera") redirect("/rep/redefinir?enviado=2");
  redirect("/rep/redefinir?enviado=1");
}

export default async function Esqueci({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const sp = await searchParams;
  const aj = await lerAjustes();
  return (
    <div className="rep-caixa card">
      <h1>Esqueci minha senha</h1>
      <p className="suave">Digite o e-mail do seu cadastro. Se o acesso já estiver liberado, mandamos um e-mail com um link e um código para você criar uma senha nova.</p>
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <form action={acaoPedir} className="rep-form">
        <label>E-mail cadastrado<input name="email" type="email" required autoComplete="username" /></label>
        <button className="btn destaque">Mandar e-mail</button>
      </form>
      <p className="suave" style={{ marginTop: 18 }}>
        Já tem um código? <a href="/rep/redefinir">Digitar o código</a>
        <br />Lembrou a senha? <a href="/rep/entrar">Voltar para entrar</a>
        <br />Não recebeu? <a href={`https://wa.me/${aj.whatsapp}?text=${encodeURIComponent("Olá! Esqueci minha senha da área do representante R.G.A.")}`} target="_blank" rel="noreferrer">Fale com a R.G.A no WhatsApp</a>
      </p>
    </div>
  );
}
