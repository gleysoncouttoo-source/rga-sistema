import Link from "next/link";
import { db } from "@/lib/db";
import { exigirRep } from "@/lib/repAuth";
import { STATUS_PEDIDO, classeStatus, nomeStatus } from "@/lib/rep";
import { brl, dataHora } from "@/lib/formato";

export const dynamic = "force-dynamic";

export default async function PedidosRep({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const r = await exigirRep();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const pedidos = await db.repPedido.findMany({
    where: { representanteId: r.id, ...(sp.status ? { status: sp.status } : {}), ...(q ? { OR: [{ clienteNome: { contains: q, mode: "insensitive" } }, ...(/^\d+$/.test(q) ? [{ numero: Number(q) }] : [])] } : {}) },
    orderBy: { numero: "desc" }, take: 300, include: { _count: { select: { notas: true } } },
  });
  const todos = await db.repPedido.groupBy({ by: ["status"], where: { representanteId: r.id }, _count: true });
  const cont = new Map(todos.map((t) => [t.status, t._count]));
  return (
    <>
      <h1>Meus pedidos</h1>
      <form className="linha-form" style={{ marginBottom: 14 }}>
        <label>Situação<select name="status" defaultValue={sp.status ?? ""}><option value="">Todas</option>{STATUS_PEDIDO.map(([k, n]) => <option key={k} value={k}>{n}{cont.get(k) ? ` (${cont.get(k)})` : ""}</option>)}</select></label>
        <label>Cliente ou nº<input name="q" defaultValue={q} /></label>
        <button className="btn sec">Filtrar</button>
      </form>
      {pedidos.length === 0 ? <div className="card suave">Nenhum pedido{sp.status || q ? " com esse filtro" : " ainda"}. <a href="/rep">Fazer um pedido</a></div> : (
        <div className="card lista-pedidos">
          {pedidos.map((p) => (
            <Link key={p.id} href={`/rep/pedidos/${p.numero}`} className="lp-item">
              <span className="lp-num">#{p.numero}</span>
              <span className="lp-cli"><b>{p.clienteNome}</b><small className="suave">{dataHora(p.criadoEm)} · {p.pecas} peças</small></span>
              <span className="lp-val">{brl(p.total)}</span>
              <span className="lp-selos">{p._count.notas > 0 && <span className="selo nf" title="Nota fiscal disponível">NF</span>}<span className={`selo ${classeStatus(p.status)}`}>{nomeStatus(p.status)}</span></span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
