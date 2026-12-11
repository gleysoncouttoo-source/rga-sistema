import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { exigirRep, sairRep, comoRep, hashCompativel } from "@/lib/repAuth";
import { lerAjustes, textoCondicoes, TIPOS } from "@/lib/rep";
import { lerAreas, textoAreas } from "@/lib/repArea";
import InstalarRep from "@/components/rep/InstalarRep";

async function trocarSenha(form: FormData) {
  "use server";
  const r = await exigirRep();
  const atual = String(form.get("atual") ?? ""), nova = String(form.get("nova") ?? "");
  if (!(await bcrypt.compare(atual, hashCompativel(r.senhaHash)))) redirect("/rep/conta?erro=" + encodeURIComponent("A senha atual está incorreta."));
  if (nova.length < 8) redirect("/rep/conta?erro=" + encodeURIComponent("A nova senha precisa ter pelo menos 8 caracteres."));
  const senhaHash = await bcrypt.hash(nova, 10);
  await comoRep(r, () => db.representante.update({ where: { id: r.id }, data: { senhaHash, trocarSenha: false } }));
  redirect("/rep/conta?ok=1");
}

async function sair() {
  "use server";
  await sairRep();
  redirect("/rep/entrar");
}

export default async function ContaRep({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string; trocar?: string }> }) {
  const r = await exigirRep();
  const sp = await searchParams;
  const [aj, materiais] = await Promise.all([lerAjustes(), db.repMaterial.findMany({ select: { id: true, titulo: true, nome: true, tamanho: true, url: true }, orderBy: { criadoEm: "desc" } })]);
  const cond = textoCondicoes(aj.condicoes, r);
  return (
    <>
      <h1>Minha conta</h1>
      {(sp.trocar || r.trocarSenha) && <div className="aviso alerta">Crie uma senha nova para continuar (a R.G.A gerou uma senha temporária para você).</div>}
      {sp.ok && <div className="aviso ok">Senha trocada.</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>{r.nome}</h2>
        <p className="suave">{TIPOS[r.tipo]} · {r.email} · {r.telefone}<br />{[r.empresa, `${r.cidade}/${r.uf}`, r.documento].filter(Boolean).join(" · ")}</p>
        {r.tipo === "rep" && <p>Área de atuação: <b>{textoAreas(lerAreas(r.areas)) || "não informada"}</b></p>}
        {(r.prazoEntrega || r.minimoTotal != null) && <p>{r.prazoEntrega && <>Prazo de entrega: <b>{r.prazoEntrega}</b>. </>}Pedido mínimo: <b>{r.minimoTotal ?? aj.minimoTotal} peças</b>.</p>}
        <p className="suave">Para mudar seus dados, fale com a R.G.A: <a href={`https://wa.me/${aj.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp</a></p>
      </div>
      {cond && <div className="card"><h2 style={{ marginTop: 0 }}>Condições comerciais</h2><p style={{ whiteSpace: "pre-wrap" }}>{cond}</p></div>}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>App no celular</h2>
        <InstalarRep fixo />
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Materiais</h2>
        {materiais.length === 0 ? <p className="suave">Nenhum material no momento.</p> : (
          <ul className="rep-materiais">{materiais.map((m) => <li key={m.id}><span><b>{m.titulo}</b><small className="suave">{m.nome}{m.tamanho ? ` · ${(m.tamanho / 1048576).toFixed(1).replace(".", ",")} MB` : ""}</small></span><a className="btn sec peq" href={m.url || `/rep/material/${m.id}`} target="_blank" rel="noreferrer">Baixar</a></li>)}</ul>
        )}
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Trocar senha</h2>
        <form action={trocarSenha} className="campos">
          <label>Senha atual<input name="atual" type="password" required autoComplete="current-password" /></label>
          <label>Nova senha (mínimo 8)<input name="nova" type="password" required minLength={8} autoComplete="new-password" /></label>
          <div className="acoes inteiro"><button className="btn">Trocar senha</button></div>
        </form>
      </div>
      <form action={sair}><button className="btn sec">Sair</button></form>
    </>
  );
}
