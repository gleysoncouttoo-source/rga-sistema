import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { PERIODOS, STATUS_COMISSAO, filtroData, nomeStatus, periodo } from "@/lib/rep";
import { brl, dataDia } from "@/lib/formato";
import { dia } from "@/lib/datas";
import MarcarTodos from "@/components/rep/MarcarTodos";

async function pagar(form: FormData) {
  "use server";
  const u = await exigir("representantes", "aprovar");
  const ids = form.getAll("ids").map(Number).filter(Boolean);
  if (!ids.length) redirect("/representantes/comissoes?erro=" + encodeURIComponent("Marque os pedidos."));
  const d = String(form.get("data") || "");
  const quando = /^\d{4}-\d{2}-\d{2}$/.test(d) ? dia(d) : dia();
  const peds = await db.repPedido.findMany({ where: { id: { in: ids }, comissaoStatus: { in: ["prevista", "a_pagar"] } }, include: { representante: true } });
  await db.repPedido.updateMany({ where: { id: { in: peds.map((p) => p.id) } }, data: { comissaoStatus: "paga", comissaoPagaEm: quando } });
  if (form.get("financeiro") === "1") {
    const porRep = new Map<number, typeof peds>();
    for (const p of peds) porRep.set(p.representanteId, [...(porRep.get(p.representanteId) ?? []), p]);
    for (const ps of porRep.values()) {
      const r = ps[0].representante;
      await db.contaPagar.create({ data: {
        descricao: `Comissão ${r.nome} — pedidos ${ps.map((p) => `#${p.numero}`).join(", ")}`.slice(0, 250), categoria: "Comissões", favorecido: r.nome, documento: r.documento || null,
        valor: Math.round(ps.reduce((s, p) => s + p.comissaoValor, 0) * 100) / 100, vencimento: quando, status: "pago", pagoEm: quando, formaPagamento: "pix",
      } });
    }
  }
  await auditar(u.nome, "pagou comissões de representantes", `${peds.length} pedido(s) · ${brl(peds.reduce((s, p) => s + p.comissaoValor, 0))}`);
  redirect("/representantes/comissoes?msg=" + encodeURIComponent(`${peds.length} comissão(ões) marcada(s) como paga(s).`));
}

export default async function Comissoes({ searchParams }: { searchParams: Promise<{ st?: string; rep?: string; per?: string; msg?: string; erro?: string }> }) {
  const u = await exigir("representantes");
  const sp = await searchParams;
  const st = sp.st ?? "a_pagar";
  const per = periodo(sp.per, "tudo");
  const where = { ...(st !== "todas" ? { comissaoStatus: st } : { comissaoStatus: { not: "cancelada" } }), ...(sp.rep ? { representanteId: Number(sp.rep) } : {}), ...filtroData(per) };
  const [peds, reps, resumo] = await Promise.all([
    db.repPedido.findMany({ where, include: { representante: { select: { nome: true } } }, orderBy: [{ representanteId: "asc" }, { numero: "asc" }], take: 1000 }),
    db.representante.findMany({ where: { pedidos: { some: {} } }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
    db.repPedido.groupBy({ by: ["representanteId", "comissaoStatus"], where: filtroData(per), _sum: { comissaoValor: true, total: true } }),
  ]);
  const nomes = new Map(reps.map((r) => [r.id, r.nome]));
  const porRep = [...new Set(resumo.map((x) => x.representanteId))].map((id) => {
    const v = (s: string) => resumo.find((x) => x.representanteId === id && x.comissaoStatus === s)?._sum.comissaoValor ?? 0;
    const vendido = resumo.filter((x) => x.representanteId === id && x.comissaoStatus !== "cancelada").reduce((s, x) => s + (x._sum.total ?? 0), 0);
    return { id, nome: nomes.get(id) ?? `#${id}`, vendido, prevista: v("prevista"), aPagar: v("a_pagar"), paga: v("paga") };
  }).sort((a, b) => b.aPagar - a.aPagar || b.vendido - a.vendido);
  const tot = (k: "prevista" | "aPagar" | "paga") => porRep.reduce((s, r) => s + r[k], 0);
  const aprova = pode(u.permissoes, "representantes", "aprovar");
  return (
    <>
      <h1>Comissões</h1>
      {sp.msg && <div className="aviso ok">{sp.msg}</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <p className="suave">A comissão de cada pedido = total do pedido × % do representante (o padrão fica em Catálogo e preços → Ajustes). Ela nasce <b>prevista</b>, fica <b>a pagar</b> quando o pedido é faturado e <b>cancelada</b> se o pedido for cancelado.</p>
      <div className="grade">
        <div className="kpi"><div className="r">Prevista · {per.nome}</div><div className="v">{brl(tot("prevista"))}</div></div>
        <div className="kpi"><div className="r">A pagar · {per.nome}</div><div className="v">{brl(tot("aPagar"))}</div></div>
        <div className="kpi"><div className="r">Paga · {per.nome}</div><div className="v">{brl(tot("paga"))}</div></div>
      </div>
      <div className="card tabela">
        <table>
          <thead><tr><th>Representante</th><th className="n">Vendido</th><th className="n">Prevista</th><th className="n">A pagar</th><th className="n">Paga</th></tr></thead>
          <tbody>{porRep.map((r) => <tr key={r.id}><td><Link href={`?rep=${r.id}&per=${per.k}&st=todas`}>{r.nome}</Link></td><td className="n">{brl(r.vendido)}</td><td className="n">{brl(r.prevista)}</td><td className="n"><b>{brl(r.aPagar)}</b></td><td className="n">{brl(r.paga)}</td></tr>)}</tbody>
        </table>
        {porRep.length === 0 && <p className="suave">Nenhum pedido no período.</p>}
      </div>

      <h2>Pedidos</h2>
      <form className="linha-form card" style={{ padding: 12 }}>
        <label>Comissão<select name="st" defaultValue={st}><option value="todas">Todas</option>{Object.entries(STATUS_COMISSAO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Representante<select name="rep" defaultValue={sp.rep ?? ""}><option value="">Todos</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}</select></label>
        <label>Período do pedido<select name="per" defaultValue={per.k}>{PERIODOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <button className="btn sec">Filtrar</button>
      </form>
      <form action={pagar}>
        <div className="card tabela">
          <table>
            <thead><tr>{aprova && <th><MarcarTodos nome="ids" /></th>}<th>Pedido</th><th>Representante</th><th>Cliente</th><th className="n">Total</th><th className="n">%</th><th className="n">Comissão</th><th>Situação</th></tr></thead>
            <tbody>{peds.map((p) => (
              <tr key={p.id}>
                {aprova && <td>{(p.comissaoStatus === "prevista" || p.comissaoStatus === "a_pagar") && <input type="checkbox" name="ids" value={p.id} aria-label={`Pedido ${p.numero}`} />}</td>}
                <td><Link href={`/representantes/pedidos/${p.numero}`}>#{p.numero}</Link><div className="suave">{dataDia(p.criadoEm)} · {nomeStatus(p.status)}</div></td>
                <td>{p.representante.nome}</td><td>{p.clienteNome}</td>
                <td className="n">{brl(p.total)}</td><td className="n">{p.comissaoPct.toLocaleString("pt-BR")}%</td><td className="n"><b>{brl(p.comissaoValor)}</b></td>
                <td><span className={`selo ${p.comissaoStatus === "paga" ? "ok" : p.comissaoStatus === "a_pagar" ? "alerta" : ""}`}>{STATUS_COMISSAO[p.comissaoStatus]}</span>{p.comissaoPagaEm && <div className="suave">{dataDia(p.comissaoPagaEm)}</div>}</td>
              </tr>
            ))}</tbody>
          </table>
          {peds.length === 0 && <p className="suave">Nenhum pedido com esse filtro.</p>}
          {peds.length > 0 && <p className="suave">Total listado: <b>{brl(peds.reduce((s, p) => s + p.comissaoValor, 0))}</b></p>}
        </div>
        {aprova && peds.some((p) => p.comissaoStatus === "prevista" || p.comissaoStatus === "a_pagar") && (
          <div className="card linha-form">
            <label>Pago em<input type="date" name="data" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
            <label className="chk"><input type="checkbox" name="financeiro" value="1" defaultChecked /> Lançar no Financeiro como pago (uma conta por representante)</label>
            <button className="btn">Marcar marcadas como pagas</button>
          </div>
        )}
      </form>
    </>
  );
}
