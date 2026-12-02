import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { dataHora } from "@/lib/formato";
import { limparPreco, ultimaLeituraSite } from "@/lib/precosSite";
import AbasVendas from "@/components/AbasVendas";

async function salvar(form: FormData) {
  "use server";
  const u = await exigir("vendas", "editar");
  const itens = await db.item.findMany({ where: { tipo: "produto", ativo: true }, select: { id: true, precoRepAvista: true, precoRepCartao: true, precoRepParcelado: true } });
  let mudou = 0;
  for (const it of itens) {
    if (!form.has(`av_${it.id}`)) continue;
    const av = limparPreco(String(form.get(`av_${it.id}`) ?? "").replace(",", "."));
    const ca = limparPreco(String(form.get(`ca_${it.id}`) ?? "").replace(",", "."));
    const pa = limparPreco(String(form.get(`pa_${it.id}`) ?? "").replace(",", "."));
    if (av === it.precoRepAvista && ca === it.precoRepCartao && pa === it.precoRepParcelado) continue;
    await db.item.update({ where: { id: it.id }, data: { precoRepAvista: av, precoRepCartao: ca, precoRepParcelado: pa } });
    mudou++;
  }
  if (mudou) await auditar(u.nome, "alterou preços do site", `${mudou} produto(s)`);
  revalidatePath("/vendas/precos-site");
  redirect("/vendas/precos-site?ok=" + mudou);
}

const CSS = `@media (max-width: 640px) {
  .precos-site table, .precos-site tbody { display: block; }
  .precos-site thead { display: none; }
  .precos-site tr { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px 8px; padding: 10px 0; border-bottom: 1px solid var(--linha, #e5e5e0); }
  .precos-site td { display: block; padding: 0; border: 0; }
  .precos-site td:first-child { grid-column: 1 / -1; }
  .precos-site td[data-l]::before { content: attr(data-l); display: block; font-size: .72rem; color: #6b6e73; text-align: left; margin-bottom: 2px; }
  .precos-site td input { width: 100% !important; }
}`;

const v = (n: number | null) => (n == null ? "" : n.toFixed(2).replace(".", ","));

export default async function PrecosSite({ searchParams }: { searchParams: Promise<{ ok?: string; q?: string }> }) {
  const u = await exigir("vendas");
  const sp = await searchParams;
  const edita = pode(u.permissoes, "vendas", "editar");
  const q = (sp.q ?? "").trim().toUpperCase();
  const [todos, lido] = await Promise.all([
    db.item.findMany({ where: { tipo: "produto", ativo: true }, select: { id: true, codigo: true, nome: true, foto: true, precoRepAvista: true, precoRepCartao: true, precoRepParcelado: true }, orderBy: [{ codigo: "asc" }, { nome: "asc" }] }),
    ultimaLeituraSite(),
  ]);
  const lista = q ? todos.filter((i) => (i.codigo ?? "").toUpperCase().includes(q) || i.nome.toUpperCase().includes(q)) : todos;
  const completos = todos.filter((i) => i.codigo && i.precoRepAvista != null && i.precoRepCartao != null && i.precoRepParcelado != null).length;
  const minutos = lido ? Math.round((Date.now() - lido.getTime()) / 60000) : null;
  return (
    <>
      <h1>Vendas</h1>
      <AbasVendas ativo="precos-site" />
      {sp.ok != null && <div className="aviso ok">{sp.ok === "0" ? "Nada mudou." : `Salvo (${sp.ok} produto(s)). O site pega os preços novos em até 5 minutos.`}</div>}
      <p className="suave">
        Estes são os preços que os representantes e clientes veem na <b>Área do representante</b> do site rgaindustria.com.br.
        Mude aqui: o site busca sozinho a cada 5 minutos. No site, a aba de preços desses produtos fica só para consulta.
        Produto com algum dos 3 preços em branco continua com o preço que está no site.
      </p>
      <div className={`aviso ${lido && minutos! <= 30 ? "ok" : "alerta"}`}>
        {lido ? <>Última vez que o site buscou os preços: <b>{dataHora(lido)}</b>{minutos! > 30 && " (faz tempo; confira se a ligação no site está ligada)"}.</> : "O site ainda não buscou os preços. A ligação começa a funcionar quando o pacote do site for publicado na Hostinger."}
        {" "}{completos} de {todos.length} produtos com os 3 preços.
      </div>
      <form className="linha-form" style={{ margin: "12px 0" }}>
        <input name="q" placeholder="Procurar por código ou nome" defaultValue={sp.q ?? ""} />
        <button className="btn sec">Procurar</button>
        {q && <a className="btn sec" href="/vendas/precos-site">Limpar</a>}
      </form>
      <form action={salvar}>
        <style>{CSS}</style>
        <div className="card tabela precos-site">
          <table>
            <thead><tr><th>Produto</th><th className="n">Atacado à vista</th><th className="n">Cartão</th><th className="n">Parcelado atacado</th></tr></thead>
            <tbody>{lista.map((i) => (
              <tr key={i.id}>
                <td>
                  <div className="com-foto">
                    <span className="mini">{i.foto ? <img src={i.foto} alt="" /> : null}</span>
                    <span className="t"><Link href={`/produtos/${i.id}`}>{i.codigo ?? "sem código"}</Link><small className="suave">{i.nome}</small></span>
                  </div>
                </td>
                <td className="n" data-l="Atacado à vista"><input name={`av_${i.id}`} inputMode="decimal" defaultValue={v(i.precoRepAvista)} disabled={!edita} style={{ width: 90, textAlign: "right" }} /></td>
                <td className="n" data-l="Cartão"><input name={`ca_${i.id}`} inputMode="decimal" defaultValue={v(i.precoRepCartao)} disabled={!edita} style={{ width: 90, textAlign: "right" }} /></td>
                <td className="n" data-l="Parcelado"><input name={`pa_${i.id}`} inputMode="decimal" defaultValue={v(i.precoRepParcelado)} disabled={!edita} style={{ width: 90, textAlign: "right" }} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {edita && <div className="acoes" style={{ marginTop: 12 }}><button className="btn">Salvar preços</button></div>}
      </form>
    </>
  );
}
