import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { exigirRep } from "@/lib/repAuth";
import { STATUS_PEDIDO, STATUS_COMISSAO, classeStatus, nomeCondicao, nomeStatus } from "@/lib/rep";
import { brl, dataDia, dataHora } from "@/lib/formato";
import { RepetirPedido, LimparCarrinho } from "@/components/rep/AcoesCarrinho";
import NotaFiscal from "@/components/rep/NotaFiscal";
import { notasDoPedido } from "@/lib/repNotas";

export const dynamic = "force-dynamic";

export default async function PedidoRepDetalhe({ params, searchParams }: { params: Promise<{ numero: string }>; searchParams: Promise<{ novo?: string }> }) {
  const r = await exigirRep();
  const { numero } = await params;
  const sp = await searchParams;
  const p = await db.repPedido.findFirst({ where: { numero: Number(numero) || 0, representanteId: r.id }, include: { itens: true, eventos: { orderBy: { criadoEm: "asc" } } } });
  if (!p) notFound();
  const notas = await notasDoPedido(p.id);
  const fluxo = STATUS_PEDIDO.filter(([k]) => k !== "cancelado");
  const pos = fluxo.findIndex(([k]) => k === p.status);
  return (
    <>
      {sp.novo && <><LimparCarrinho /><div className="aviso ok">Pedido #{p.numero} enviado! A R.G.A já foi avisada. Acompanhe a situação por aqui.</div></>}
      <div className="topo"><h1 style={{ margin: 0 }}>Pedido #{p.numero}</h1><span className={`selo ${classeStatus(p.status)}`}>{nomeStatus(p.status)}</span></div>
      {p.status !== "cancelado" ? (
        <ol className="rep-etapas">{fluxo.map(([k, n], i) => <li key={k} className={i < pos ? "feito" : i === pos ? "atual" : ""}>{n}</li>)}</ol>
      ) : <div className="aviso erro">Pedido cancelado.</div>}
      {p.resposta && <div className="aviso alerta"><b>Recado da R.G.A:</b> {p.resposta}</div>}
      <div className="grade">
        <div className="kpi"><div className="r">Cliente</div><div style={{ fontWeight: 700 }}>{p.clienteNome}</div><div className="r">{[p.clienteCidade, p.clienteDocumento].filter(Boolean).join(" · ")}</div></div>
        <div className="kpi"><div className="r">Total · {nomeCondicao(p.condicao) || "—"}</div><div className="v">{brl(p.total)}</div><div className="r">{p.pecas} peças</div></div>
        <div className="kpi"><div className="r">Sua comissão ({p.comissaoPct.toLocaleString("pt-BR")}%)</div><div className="v">{brl(p.comissaoValor)}</div><div className="r">{STATUS_COMISSAO[p.comissaoStatus]}{p.comissaoPagaEm ? ` em ${dataDia(p.comissaoPagaEm)}` : ""}</div></div>
        {(p.previsaoEntrega || p.notaFiscal || p.rastreio) && <div className="kpi"><div className="r">Entrega</div>{p.previsaoEntrega && <div>Previsão: <b>{dataDia(p.previsaoEntrega)}</b></div>}{p.notaFiscal && <div>NF: {p.notaFiscal}</div>}{p.rastreio && <div>Rastreio: {p.rastreio}</div>}</div>}
      </div>
      {notas.length > 0 && <div className="card"><NotaFiscal notas={notas} /></div>}
      <div className="card tabela">
        <table>
          <thead><tr><th>Produto</th><th className="n">Qtd.</th><th className="n">Preço</th><th className="n">Total</th></tr></thead>
          <tbody>{p.itens.map((i) => (
            <tr key={i.id}><td>{i.produtoNome}<div className="suave">{[i.codigo, i.variacao].filter(Boolean).join(" · ")}</div></td><td className="n">{i.quantidade}</td><td className="n">{brl(i.precoUnit)}</td><td className="n">{i.precoUnit != null ? brl(i.precoUnit * i.quantidade) : "—"}</td></tr>
          ))}</tbody>
        </table>
        {p.observacoes && <p className="motivo"><b>Observações:</b> {p.observacoes}</p>}
      </div>
      <h2>Histórico</h2>
      <div className="card">
        <ul className="rep-historico">{p.eventos.map((e) => <li key={e.id}><span className={`selo ${classeStatus(e.status)}`}>{nomeStatus(e.status)}</span> <span className="suave">{dataHora(e.criadoEm)}</span>{e.nota && <div>{e.nota}</div>}</li>)}</ul>
      </div>
      <div className="acoes"><RepetirPedido itens={p.itens.map((i) => ({ p: i.produtoId, k: i.codigo || i.variacao, q: i.quantidade }))} /><a className="btn sec" href="/rep/pedidos">Voltar</a></div>
    </>
  );
}
