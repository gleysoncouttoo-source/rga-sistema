import { redirect } from "next/navigation";
import { entrarRep, repAtual } from "@/lib/repAuth";
import { lerAjustes } from "@/lib/rep";
import LimparGuardado from "@/components/rep/LimparGuardado";

async function acaoEntrar(form: FormData) {
  "use server";
  const r = await entrarRep(String(form.get("email") || ""), String(form.get("senha") || ""));
  if (typeof r === "string") redirect("/rep/entrar?erro=" + encodeURIComponent(r));
  redirect(r.trocarSenha ? "/rep/conta?trocar=1" : "/rep");
}

export default async function EntrarRep({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string; senha?: string }> }) {
  if (await repAtual()) redirect("/rep");
  const sp = await searchParams;
  const aj = await lerAjustes();
  return (
    <div className="rep-caixa card">
      <LimparGuardado />
      <h1>Entrar</h1>
      <p className="suave">Área exclusiva para representantes e clientes R.G.A: catálogo com preços, pedidos e comissões.</p>
      {sp.ok && <div className="aviso ok">Cadastro enviado! Você recebe o acesso quando a R.G.A aprovar.</div>}
      {sp.senha && <div className="aviso ok">Senha nova salva! Entre com ela.</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <form action={acaoEntrar} className="rep-form">
        <label>E-mail<input name="email" type="email" required autoComplete="username" /></label>
        <label>Senha<input name="senha" type="password" required autoComplete="current-password" /></label>
        <button className="btn destaque">Entrar</button>
      </form>
      <p style={{ marginTop: 12 }}><a href="/rep/esqueci">Esqueci minha senha</a></p>
      <p className="suave" style={{ marginTop: 18 }}>
        Ainda não tem acesso? <a href="/rep/cadastro">Pedir cadastro</a>
        <br />Precisa de ajuda? <a href={`https://wa.me/${aj.whatsapp}?text=${encodeURIComponent("Olá! Preciso de ajuda para entrar na área do representante R.G.A.")}`} target="_blank" rel="noreferrer">Fale com a R.G.A no WhatsApp</a>
      </p>
    </div>
  );
}
