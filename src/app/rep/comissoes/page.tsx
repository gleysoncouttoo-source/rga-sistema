import Link from "next/link";
import { db } from "@/lib/db";
import { exigirRep } from "@/lib/repAuth";
import { STATUS_COMISSAO, nomeStatus } from "@/lib/rep";
import { brl, dataDia } from "@/lib/formato";
import Comprovantes from "@/components/rep/Comprovantes";
import { comprovantes } from "@/lib/repComprovantes";

export const dynamic = "force-dynamic";

const mesDe = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });

export default async function ComissoesRep() {
  const r = await exigirRep();
  const peds = await db.repPedido.findMany({ where: { representanteId: r.id, comissaoStatus: { not: "cancelada" } }, orderBy: { criadoEm: "desc" }, take: 500 });
  const comps = await comprovantes({ representanteId: r.id }, 200);
  const soma = (st: string) => peds.filter((p) => p.comissaoStatus === st).reduce((s, p) => s + p.comissaoValor, 0);
  const meses = new Map<string, typeof peds>();
  for (const p of peds) { const k = mesDe(p.criadoEm); meses.set(k, [...(meses.get(k) ?? []), p]); }
  return (
    <>
      <h1>Minhas comissões</h1>
      <p className="suave">A comissão nasce <b>prevista</b> quando o pedido entra, fica <b>a receber</b> quando o pedido é faturado e vira <b>paga</b> quando a R.G.A paga. Pedido cancelado não gera comissão.</p>
      <div className="grade">
        <div className="kpi"><div className="r">Prevista</div><div className="v">{brl(soma("prevista"))}</div><div className="r">pedidos ainda não faturados</div></div>
        <div className="kpi"><div className="r">A receber</div><div className="v">{brl(soma("a_pagar"))}</div><div className="r">pedidos faturados</div></div>
        <div className="kpi"><div className="r">Recebida</div><div className="v">{brl(soma("paga"))}</div><div className="r">já paga</div></div>
      </div>
      <div className="card" id="comprovantes">
        <h2 style={{ marginTop: 0 }}>Comprovantes de pagamento</h2>
        <Comprovantes lista={comps} />
      </div>
      {[...meses].map(([mes, ps]) => (
        <div key={mes} className="card tabela">
          <h2 style={{ marginTop: 0, textTransform: "capitalize" }}>{mes} · {brl(ps.reduce((s, p) => s + p.comissaoValor, 0))}</h2>
          <table>
            <thead><tr><th>Pedido</th><th>Cliente</th><th className="n">Vendido / faturado</th><th className="n">%</th><th className="n">Comissão</th><th>Situação</th></tr></thead>
            <tbody>{ps.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/rep/pedidos/${p.numero}`}>#{p.numero}</Link><div className="suave">{nomeStatus(p.status)}</div></td>
                <td>{p.clienteNome}</td><td className="n">{brl(p.valorFaturado ?? p.total)}{p.notaFiscal && <div className="suave">NF {p.notaFiscal}</div>}</td><td className="n">{p.comissaoPct.toLocaleString("pt-BR")}%</td><td className="n"><b>{brl(p.comissaoValor)}</b></td>
                <td><span className={`selo ${p.comissaoStatus === "paga" ? "ok" : p.comissaoStatus === "a_pagar" ? "alerta" : ""}`}>{STATUS_COMISSAO[p.comissaoStatus]}{p.comissaoPagaEm ? ` ${dataDia(p.comissaoPagaEm)}` : ""}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      {peds.length === 0 && <div className="card suave">Nenhuma comissão ainda.</div>}
    </>
  );
}
