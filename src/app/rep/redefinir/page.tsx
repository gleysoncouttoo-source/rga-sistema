import { redirect } from "next/navigation";
import { conferirRedefinicao, gravarSenhaNova } from "@/lib/repSenha";

export const metadata = { title: "Criar senha nova | R.G.A" };

async function acaoRedefinir(form: FormData) {
  "use server";
  const t = String(form.get("t") || "");
  const volta = (msg: string) => redirect(`/rep/redefinir?${t ? `t=${encodeURIComponent(t)}&` : ""}erro=${encodeURIComponent(msg)}`);
  const nova = String(form.get("nova") || "");
  if (nova.length < 8) volta("A senha nova precisa ter pelo menos 8 caracteres.");
  if (nova !== String(form.get("confirma") || "")) volta("As duas senhas não são iguais.");
  const r = await conferirRedefinicao(t ? { token: t } : { email: String(form.get("email") || ""), codigo: String(form.get("codigo") || "") });
  if (typeof r === "string") volta(r);
  await gravarSenhaNova(r as number, nova);
  redirect("/rep/entrar?senha=1");
}

export default async function Redefinir({ searchParams }: { searchParams: Promise<{ t?: string; erro?: string; enviado?: string }> }) {
  const sp = await searchParams;
  const t = (sp.t ?? "").replace(/[^a-f0-9]/gi, "");
  return (
    <div className="rep-caixa card">
      <h1>Criar senha nova</h1>
      {sp.enviado === "2" && <div className="aviso alerta">Já mandamos um e-mail há menos de 1 minuto. Espere chegar (veja também o spam e a aba Promoções) antes de pedir outro.</div>}
      {sp.enviado === "1" && <div className="aviso ok">Se o e-mail for de uma conta liberada, mandamos o link e o código agora. Veja a caixa de entrada e também o spam. Vale por 30 minutos.</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <form action={acaoRedefinir} className="rep-form">
        {t ? <input type="hidden" name="t" value={t} /> : (
          <>
            <label>E-mail cadastrado<input name="email" type="email" required autoComplete="username" /></label>
            <label>Código do e-mail (6 números)<input name="codigo" inputMode="numeric" pattern="[0-9 ]{6,8}" required autoComplete="one-time-code" /></label>
          </>
        )}
        <label>Senha nova (mínimo 8)<input name="nova" type="password" required minLength={8} autoComplete="new-password" /></label>
        <label>Repita a senha nova<input name="confirma" type="password" required minLength={8} autoComplete="new-password" /></label>
        <button className="btn destaque">Salvar senha nova</button>
      </form>
      <p className="suave" style={{ marginTop: 18 }}>
        Não chegou nada? <a href="/rep/esqueci">Pedir outro e-mail</a>
        <br /><a href="/rep/entrar">Voltar para entrar</a>
      </p>
    </div>
  );
}
