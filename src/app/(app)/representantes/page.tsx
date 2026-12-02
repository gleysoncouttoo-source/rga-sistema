import Link from "next/link";
import { db } from "@/lib/db";
import { exigir } from "@/lib/auth";
import { STATUS_PEDIDO, STATUS_COMISSAO, PERIODOS, classeStatus, filtroData, nomeStatus, periodo } from "@/lib/rep";
import { brl, dataHora } from "@/lib/formato";

export const dynamic = "force-dynamic";

export default async function PedidosRepresentantes({ searchParams }: { searchParams: Promise<{ status?: string; rep?: string; per?: string; q?: string }> }) {
  await exigir("representantes");
  const sp = await searchParams;
  const per = periodo(sp.per, "tudo");
  const q = (sp.q ?? "").trim();
  const where = {
    ...(sp.status === "abertos" ? { status: { in: ["recebido", "em_analise", "aprovado", "em_producao"] } } : sp.status ? { status: sp.status } : {}),
    ...(sp.rep ? { representanteId: Number(sp.rep) } : {}),
    ...filtroData(per),
    ...(q ? { OR: [{ clienteNome: { contains: q, mode: "insensitive" as const } }, ...(/^\d+$/.test(q) ? [{ numero: Number(q) }] : [])] } : {}),
  };
  const [pedidos, reps, cont, pendentes] = await Promise.all([
    db.repPedido.findMany({ where, include: { representante: { select: { nome: true, tipo: true } } }, orderBy: { numero: "desc" }, take: 400 }),
    db.representante.findMany({ where: { pedidos: { some: {} } }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
    db.repPedido.groupBy({ by: ["status"], _count: true, _sum: { total: true } }),
    db.representante.count({ where: { status: "pendente" } }),
  ]);
  const c = (s: string) => cont.find((x) => x.status === s);
  const abertos = ["aprovado", "em_producao"].reduce((s, k) => s + (c(k)?._count ?? 0), 0);
  const total = pedidos.filter((p) => p.status !== "cancelado").reduce((s, p) => s + p.total, 0);
  return (
    <>
      <h1>Pedidos dos representantes</h1>
      {pendentes > 0 && <div className="aviso alerta"><b>{pendentes} cadastro(s)</b> aguardando aprovação. <Link href="/representantes/lista?status=pendente">Ver cadastros</Link></div>}
      <div className="grade">
        <a className="kpi" href="?status=recebido"><div className="r">Novos (recebidos)</div><div className="v">{c("recebido")?._count ?? 0}</div><div className="r">para conferir</div></a>
        <a className="kpi" href="?status=em_analise"><div className="r">Em análise</div><div className="v">{c("em_analise")?._count ?? 0}</div></a>
        <a className="kpi" href="?status=abertos"><div className="r">Aprovados / em produção</div><div className="v">{abertos}</div></a>
        <a className="kpi" href="?status=faturado"><div className="r">Faturados</div><div className="v">{c("faturado")?._count ?? 0}</div><div className="r">a enviar</div></a>
      </div>
      <form className="linha-form card" style={{ padding: 12 }}>
        <label>Situação<select name="status" defaultValue={sp.status ?? ""}><option value="">Todas</option><option value="abertos">Em aberto (até produção)</option>{STATUS_PEDIDO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Representante<select name="rep" defaultValue={sp.rep ?? ""}><option value="">Todos</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}</select></label>
        <label>Período<select name="per" defaultValue={per.k}>{PERIODOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Cliente ou nº<input name="q" defaultValue={q} /></label>
        <button className="btn sec">Filtrar</button>
      </form>
      <p className="suave">{pedidos.length} pedido(s) · {brl(total)} (sem cancelados)</p>
      <div className="card tabela">
        <table>
          <thead><tr><th>Nº</th><th>Data</th><th>Representante</th><th>Cliente</th><th className="n">Peças</th><th className="n">Total</th><th>Situação</th><th>Comissão</th></tr></thead>
          <tbody>{pedidos.map((p) => (
            <tr key={p.id}>
              <td><Link href={`/representantes/pedidos/${p.numero}`}><b>#{p.numero}</b></Link></td>
              <td>{dataHora(p.criadoEm)}</td>
              <td>{p.representante.nome}{p.representante.tipo === "cliente" && <div className="suave">cliente direto</div>}</td>
              <td>{p.clienteNome}{p.clienteCidade && <div className="suave">{p.clienteCidade}</div>}</td>
              <td className="n">{p.pecas}</td><td className="n">{brl(p.total)}</td>
              <td><span className={`selo ${classeStatus(p.status)}`}>{nomeStatus(p.status)}</span></td>
              <td>{brl(p.comissaoValor)}<div className="suave">{STATUS_COMISSAO[p.comissaoStatus]}</div></td>
            </tr>
          ))}</tbody>
        </table>
        {pedidos.length === 0 && <p className="suave">Nenhum pedido com esse filtro.</p>}
      </div>
    </>
  );
}
