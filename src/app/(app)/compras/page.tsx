import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { exigir } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { aprovarCompra, cancelarCompra, criarComprasSemana, reprogramarCompra } from "@/lib/planejamento";
import { somaDias } from "@/lib/datas";
import { brl, dataDia, qtd } from "@/lib/formato";
import { chave, dia } from "@/lib/datas";
import { STATUS_COMPRA } from "@/lib/rotulos";
import AbasCompras from "@/components/AbasCompras";
import { previsaoSemana } from "@/lib/previsaoSemana";

async function acao(form: FormData) {
  "use server";
  const id = Number(form.get("id")), a = String(form.get("a"));
  const u = await exigir("compras", a === "reprogramar" ? "editar" : "aprovar");
  try {
    if (a === "aprovar") await aprovarCompra(id, u.nome);
    if (a === "cancelar") await cancelarCompra(id, u.nome);
    if (a === "reprogramar") {
      const f = String(form.get("fornecedorId") ?? "");
      const d = String(form.get("data") || "");
      const pz = String(form.get("prazo") ?? "").trim();
      await reprogramarCompra(id, { fornecedorId: f === "" ? undefined : Number(f) || null, data: d ? dia(d) : null, prazoEntregaDias: pz === "" ? undefined : Math.max(0, Number(pz) || 0) }, u.nome);
    }
  } catch (e) {
    redirect("/compras?erro=" + encodeURIComponent((e as Error).message));
  }
  revalidatePath("/compras");
  redirect(`/compras#c${id}`);
}

async function semana(form: FormData) {
  "use server";
  const a = String(form.get("a"));
  const u = await exigir(a === "producao" ? "producao" : "compras", "criar");
  const prev = await previsaoSemana();
  if (a === "producao") {
    const faz = prev.produzir.filter((p) => p.produzir > 0);
    const numeros: string[] = [];
    for (const p of faz) {
      const ult = await db.lote.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
      const l = await db.lote.create({ data: { numero: `L-${String((ult?.id ?? 0) + 1).padStart(4, "0")}`, itemId: p.itemId, planejado: p.produzir, criadoPor: u.nome } });
      numeros.push(`${l.numero} ${p.codigo} × ${p.produzir}`);
    }
    await db.auditoria.create({ data: { usuario: u.nome, acao: "criou ordens de produção da semana", detalhe: numeros.join(", ") || "nada a produzir" } });
    revalidatePath("/compras");
    redirect("/compras?ok=" + encodeURIComponent(numeros.length ? `${numeros.length} ordem(ns) de produção criada(s): ${numeros.join(" · ")}. Elas aparecem em Produção.` : "Nada a produzir: o estoque e os lotes abertos já cobrem a semana.") + "#previsao");
  }
  const itens = prev.faltas.filter((f) => f.comprar > 0).map((f) => ({ itemId: f.itemId, quantidade: f.comprar }));
  const criadas = await criarComprasSemana(itens, somaDias(dia(), 7), u.nome);
  revalidatePath("/compras");
  redirect("/compras?ok=" + encodeURIComponent(criadas.length ? `Compra da semana lançada: ${criadas.map((c) => "#" + c).join(", ")}. Confira e aprove abaixo.` : "Nada a comprar para a semana."));
}

export default async function Compras({ searchParams }: { searchParams: Promise<{ erro?: string; ver?: string; ok?: string }> }) {
  const u = await exigir("compras");
  const sp = await searchParams;
  const todos = sp.ver === "todos";
  const [compras, fornecedores] = await Promise.all([
    db.pedidoCompra.findMany({
      where: todos ? {} : { status: { in: ["sugerido", "aprovado"] } },
      include: { fornecedor: true, pedidoVenda: true, itens: { include: { item: true } }, boletos: { orderBy: { vencimento: "asc" } } },
      orderBy: [{ urgente: "desc" }, { dataCompra: "asc" }], take: 200,
    }),
    db.fornecedor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" } }),
  ]);
  const prev = await previsaoSemana();
  const faltam = prev.faltas.filter((f) => f.comprar > 0);
  const totalPrev = faltam.reduce((t, f) => t + f.comprar * (f.preco ?? 0), 0);
  const fechaduras = prev.vendidos.reduce((t, v) => t + v.total, 0);
  const ordem = ["sugerido", "aprovado", "recebido", "cancelado"];
  compras.sort((a, b) => ordem.indexOf(a.status) - ordem.indexOf(b.status));
  const sugeridos = compras.filter((c) => c.status === "sugerido");
  const hoje = chave(dia());
  const paraHoje = sugeridos.filter((c) => chave(c.dataCompra) <= hoje);
  const aprova = pode(u.permissoes, "compras", "aprovar"), edita = pode(u.permissoes, "compras", "editar");
  return (
    <>
      <h1>Compras</h1>
      <AbasCompras ativo="pedidos" />
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      {sp.ok && <div className="aviso ok">{sp.ok}</div>}
      {sugeridos.length > 0 && (
        <div className="aviso alerta">
          O sistema lançou {sugeridos.length} pedido(s) de compra a partir das vendas{paraHoje.length ? `, ${paraHoje.length} para comprar hoje` : ""}. Confira e aprove: ao aprovar, os boletos entram no calendário como contas a pagar.
        </div>
      )}
      <div id="previsao" className="card">
        <div className="topo" style={{ marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>Próxima semana, pela venda da semana passada</h2>
          {faltam.length > 0 ? <span className="selo alerta">{faltam.length} item(ns) a comprar · {brl(totalPrev, 0)}</span> : <span className="selo ok">Estoque cobre</span>}
        </div>
        <p className="suave">De {dataDia(prev.de)} a {dataDia(new Date(prev.ate.getTime() - 86400_000))} saíram <b>{qtd(fechaduras)}</b> fechadura(s) (Shopee, site, representantes e pedidos diretos).
          Pedido da Shopee não gera compra sozinho: vira ordem de produção, e a compra sai daqui, com a quantidade da semana. Se a próxima semana vender igual, o sistema desce na estrutura de cada uma, usa o que já tem pronto, em conjunto, em peça e em matéria-prima, e mostra abaixo o que falta comprar (já descontando o que está a caminho).</p>
        {prev.faltas.length > 0 && (
          <details open={faltam.length > 0}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Ver matéria-prima e itens comprados ({prev.faltas.length})</summary>
            <div className="tabela" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Item</th><th>Fornecedor</th><th className="n">Precisa</th><th className="n">Tem livre</th><th className="n">A caminho</th><th className="n">Comprar</th><th className="n">Valor</th></tr></thead>
                <tbody>{prev.faltas.map((f) => (
                  <tr key={f.itemId}><td><Link href={`/estoque/${f.itemId}`}>{f.nome}</Link></td><td>{f.fornecedor ?? <span className="suave">—</span>}</td><td className="n">{qtd(f.precisa, f.unidade)}</td><td className="n">{qtd(f.disponivel, f.unidade)}</td><td className="n">{qtd(f.aCaminho, f.unidade)}</td>
                    <td className="n">{f.comprar > 0 ? <b style={{ color: "var(--erro)" }}>{qtd(f.comprar, f.unidade)}</b> : <span className="suave">—</span>}</td><td className="n">{f.comprar > 0 && f.preco ? brl(f.comprar * f.preco) : ""}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        )}
        {prev.vendidos.length === 0 && <p className="suave" style={{ marginBottom: 0 }}>Nenhuma venda registrada na semana passada.</p>}
        {prev.produzir.length > 0 && (
          <details style={{ marginTop: 10 }} open={prev.produzir.some((p) => p.produzir > 0)}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Ordens de produção da semana ({prev.produzir.filter((p) => p.produzir > 0).length})</summary>
            <div className="tabela" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Fechadura</th><th className="n">Vendeu</th><th className="n">Pronta livre</th><th className="n">Em lote aberto</th><th className="n">Produzir</th></tr></thead>
                <tbody>{prev.produzir.map((p) => (
                  <tr key={p.itemId}><td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{p.foto && <img src={p.foto} alt="" width={26} height={26} style={{ borderRadius: 6, objectFit: "cover" }} />}<Link href={`/estoque/${p.itemId}`}>{p.codigo}</Link></span></td>
                    <td className="n">{qtd(p.vendido)}</td><td className="n">{qtd(p.disponivel)}</td><td className="n">{qtd(p.emLote)}</td><td className="n">{p.produzir > 0 ? <b>{qtd(p.produzir)}</b> : <span className="suave">—</span>}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        )}
        {(pode(u.permissoes, "producao", "criar") || pode(u.permissoes, "compras", "criar")) && prev.vendidos.length > 0 && (
          <div className="acoes" style={{ marginTop: 12, flexWrap: "wrap" }}>
            {pode(u.permissoes, "producao", "criar") && prev.produzir.some((p) => p.produzir > 0) && <form action={semana}><input type="hidden" name="a" value="producao" /><button className="btn">Criar ordens de produção da semana</button></form>}
            {pode(u.permissoes, "compras", "criar") && faltam.length > 0 && <form action={semana}><input type="hidden" name="a" value="compras" /><button className="btn sec">Lançar compra da semana ({brl(totalPrev, 0)})</button></form>}
          </div>
        )}
      </div>

      <div className="abas">
        <a href="/compras" className={todos ? "" : "ativo"}>Em andamento</a>
        <a href="/compras?ver=todos" className={todos ? "ativo" : ""}>Todos</a>
      </div>
      {compras.length === 0 && <div className="card suave">Nenhum pedido de compra {todos ? "" : "em andamento"}.</div>}
      {compras.map((c) => {
        const st = STATUS_COMPRA[c.status];
        const total = c.itens.reduce((t, i) => t + i.quantidade * (i.precoUnitario ?? 0), 0);
        return (
          <div id={`c${c.id}`} key={c.id} className={`card ${c.status === "sugerido" ? "sinal" : ""} ${c.urgente && c.status === "sugerido" ? "urgente" : ""}`}>
            <div className="topo" style={{ marginBottom: 4 }}>
              <div>
                <b>Compra #{c.id} · {c.fornecedor?.nome ?? <span style={{ color: "var(--erro)" }}>fornecedor a definir</span>}</b>
                <div className="suave">
                  {c.pedidoVenda ? <>Para o <Link href={`/vendas/${c.pedidoVenda.id}`}>pedido #{c.pedidoVenda.id}</Link> ({c.pedidoVenda.cliente}, entrega {dataDia(c.pedidoVenda.dataEntrega)})</> : "Compra avulsa"}
                  {c.fornecedor && ` · paga em ${c.fornecedor.prazoPagamento} dias · entrega em ${c.prazoEntregaDias ?? c.fornecedor.prazoEntregaDias} dias${c.prazoEntregaDias != null ? " (combinado nesta compra)" : ""}`}
                </div>
              </div>
              <div className="acoes">
                {c.urgente && c.status === "sugerido" && <span className="selo erro">Urgente</span>}
                <span className={`selo ${st.cls}`}>{st.nome}</span>
              </div>
            </div>
            {c.status === "sugerido" && <div className="motivo">{c.motivo}</div>}
            {c.status === "recebido" && <div className="motivo">Chegou em {dataDia(c.recebidoEm)}{c.notaFiscal ? ` · NF ${c.notaFiscal}` : ""}{c.obsRecebimento ? ` · ${c.obsRecebimento}` : ""}</div>}
            <div className="grade" style={{ margin: "10px 0" }}>
              <div><div className="suave">Comprar em</div><b>{dataDia(c.dataCompra)}</b></div>
              <div><div className="suave">Limite</div><b>{dataDia(c.dataLimite)}</b></div>
              <div><div className="suave">Chegada prevista</div><b>{dataDia(c.chegadaPrevista)}</b></div>
              <div><div className="suave">Boleto(s)</div><b>{c.boletos.map((b) => dataDia(b.vencimento)).join(", ") || "—"}</b></div>
              <div><div className="suave">Total</div><b>{brl(total)}</b></div>
            </div>
            <div className="tabela">
              <table>
                <thead><tr><th>Item</th><th className="n">Precisa</th><th className="n">Comprar</th><th className="n">Preço</th><th className="n">Total</th></tr></thead>
                <tbody>{c.itens.map((i) => (
                  <tr key={i.id}><td><Link href={`/estoque/${i.itemId}`}>{i.item.nome}</Link></td><td className="n">{qtd(i.necessaria, i.item.unidade)}</td><td className="n"><b>{qtd(i.quantidade, i.item.unidade)}</b></td><td className="n">{brl(i.precoUnitario, 2)}</td><td className="n">{brl(i.quantidade * (i.precoUnitario ?? 0))}</td></tr>
                ))}</tbody>
              </table>
            </div>
            {(c.status === "sugerido" || c.status === "aprovado") && (
              <div className="acoes" style={{ marginTop: 12 }}>
                {c.status === "sugerido" && aprova && <form action={acao}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="a" value="aprovar" /><button className="btn" disabled={!c.fornecedorId}>Aprovar compra</button></form>}
                {c.status === "aprovado" && pode(u.permissoes, "compras", "editar") && <Link className="btn" href={`/compras/receber/${c.id}`}>Material chegou</Link>}
                {edita && (
                  <form action={acao} className="acoes">
                    <input type="hidden" name="id" value={c.id} /><input type="hidden" name="a" value="reprogramar" />
                    <select name="fornecedorId" defaultValue={c.fornecedorId ?? ""} style={{ minHeight: 36 }}>
                      <option value="">{c.fornecedorId ? "mesmo fornecedor" : "escolher fornecedor"}</option>
                      {fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                    </select>
                    <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Prazo de entrega<input type="number" name="prazo" min={0} defaultValue={c.prazoEntregaDias ?? c.fornecedor?.prazoEntregaDias ?? ""} style={{ minHeight: 36, width: 70 }} />dias</label>
                    <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Data<input type="date" name="data" style={{ minHeight: 36 }} title="Deixe em branco para o sistema escolher o melhor dia" /></label>
                    <button className="btn sec peq">{c.fornecedorId ? "Salvar alteração" : "Definir fornecedor"}</button>
                  </form>
                )}
                {aprova && <form action={acao}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="a" value="cancelar" /><button className="btn sec peq">Cancelar</button></form>}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
