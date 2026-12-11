import type { Painel, Periodo } from "@/lib/shopeePainel";
import IrPara from "@/components/IrPara";
import { brl, dataHora, num } from "@/lib/formato";

function Var({ atual, antes, texto }: { atual: number; antes: number; texto: string }) {
  if (!antes) return <span className="suave">{texto}: {atual ? "sem venda antes" : "—"}</span>;
  const p = ((atual - antes) / antes) * 100;
  return <span style={{ color: p >= 0 ? "var(--ok)" : "var(--erro)", fontWeight: 600 }}>{p >= 0 ? "▲" : "▼"} {num(Math.abs(p), 0)}% <span className="suave" style={{ fontWeight: 400 }}>{texto}</span></span>;
}

const n = (v: number | null) => (v == null ? "—" : num(v));
const LINK = "https://seller.shopee.com.br/portal/sale/order";

const PERIODOS: { k: Periodo; nome: string }[] = [
  { k: "hoje", nome: "Hoje" }, { k: "ontem", nome: "Ontem" }, { k: "semana", nome: "Nesta semana" }, { k: "semanaPassada", nome: "Semana passada" },
];

export default function PainelShopee({ p, loja, atualizar, nota = true, periodo }: { p: Painel; loja: React.ReactNode; atualizar?: React.ReactNode; nota?: boolean; periodo?: Periodo }) {
  const rank = periodo && p.ranking ? p.ranking[periodo] ?? [] : null;
  const variasLojas = rank ? new Set(rank.map((r) => r.loja)).size > 1 || (p.ranking && new Set(Object.values(p.ranking).flat().map((r) => r.loja)).size > 1) : false;
  const devol = p.cancelamentos == null && p.devolucoes == null ? null : (p.cancelamentos ?? 0) + (p.devolucoes ?? 0);
  const ticket = (x: { vendas: number; pedidos: number }) => (x.pedidos ? brl(x.vendas / x.pedidos, 2) : "—");
  return (
    <>
      <div className="topo" style={{ marginBottom: 8 }}>
        <h2 style={{ margin: 0 }}>{loja}</h2>
        <div className="acoes"><span className="suave">Atualizado em {dataHora(new Date(p.em))}</span>{atualizar}</div>
      </div>

      <div className="grade">
        <a className="kpi" href={`${LINK}?type=toship`} target="_blank" rel="noreferrer"><div className="r">Envios a processar</div><div className="v" style={{ color: p.aProcessar ? "var(--erro)" : undefined }}>{n(p.aProcessar)}</div><div className="r">abrir no Seller Centre ↗</div></a>
        <div className="kpi"><div className="r">Envios processados</div><div className="v">{n(p.processados)}</div><div className="r">esperando a coleta</div></div>
        <div className="kpi"><div className="r">Devolução / reembolso / cancelamento</div><div className="v">{n(devol)}</div><div className="r">{p.cancelamentos ?? 0} cancelamento(s) · {p.devolucoes ?? "—"} devolução(ões)</div></div>
      </div>

      <div className="grade">
        <div className="kpi"><div className="r">Vendas hoje</div><div className="v">{brl(p.hoje.vendas, 0)}</div><div className="r"><Var atual={p.hoje.vendas} antes={p.ontem.vendas} texto={`vs. ontem (${brl(p.ontem.vendas, 0)})`} /></div></div>
        <div className="kpi"><div className="r">Pedidos hoje</div><div className="v">{num(p.hoje.pedidos)}</div><div className="r"><Var atual={p.hoje.pedidos} antes={p.ontem.pedidos} texto={`vs. ontem (${p.ontem.pedidos})`} /></div></div>
        <div className="kpi"><div className="r">Vendas nesta semana</div><div className="v">{brl(p.semana.vendas, 0)}</div><div className="r">{num(p.semana.pedidos)} pedidos · ticket {ticket(p.semana)}</div></div>
        <div className="kpi"><div className="r">Semana passada</div><div className="v">{brl(p.semanaPassada.vendas, 0)}</div><div className="r">{num(p.semanaPassada.pedidos)} pedidos · ticket {ticket(p.semanaPassada)}</div></div>
      </div>

      {p.ads && (
        <div className="grade">
          <div className="kpi"><div className="r">Shopee Ads · saldo</div><div className="v">{p.ads.saldo == null ? "—" : brl(p.ads.saldo, 2)}</div><div className="r">crédito para anúncios</div></div>
          <div className="kpi"><div className="r">Ads · vendas hoje</div><div className="v">{brl(p.ads.hoje.vendas, 0)}</div><div className="r">gasto {brl(p.ads.hoje.gasto, 2)} · <Var atual={p.ads.hoje.vendas} antes={p.ads.ontem.vendas} texto="vs. ontem" /></div></div>
          <div className="kpi"><div className="r">Ads · ROAS hoje</div><div className="v">{p.ads.hoje.roas == null ? "—" : num(p.ads.hoje.roas, 2)}</div><div className="r">ontem {p.ads.ontem.roas == null ? "—" : num(p.ads.ontem.roas, 2)}</div></div>
          <div className="kpi"><div className="r">Ads · nesta semana</div><div className="v">{brl(p.ads.semana.vendas, 0)}</div><div className="r">gasto {brl(p.ads.semana.gasto, 0)} · ROAS {p.ads.semana.roas == null ? "—" : num(p.ads.semana.roas, 2)}</div></div>
        </div>
      )}

      {rank && (
        <div className="tabela" style={{ marginBottom: 12 }}>
          <div className="topo" style={{ marginBottom: 6 }}>
            <h3 style={{ margin: 0 }}>Produtos que mais venderam</h3>
            <IrPara valor={`/vendas/shopee?periodo=${periodo}`} opcoes={PERIODOS.map((x) => ({ href: `/vendas/shopee?periodo=${x.k}`, nome: x.nome }))} />
          </div>
          {rank.length === 0 ? <p className="suave">Nenhuma venda neste período.</p> : (
            <table>
              <thead><tr><th style={{ width: 32 }}>#</th><th>Anúncio</th><th className="n">Unidades vendidas</th><th className="n">Valor de vendas</th></tr></thead>
              <tbody>{rank.map((r, i) => (
                <tr key={r.chave}>
                  <td>{i + 1}</td>
                  <td><div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    {r.foto ? <img src={r.foto} alt="" width={40} height={40} style={{ borderRadius: 6, objectFit: "cover", flexShrink: 0 }} /> : null}
                    <div>{r.nome}{variasLojas && <div className="suave">{r.loja}</div>}</div>
                  </div></td>
                  <td className="n">{num(r.un)}</td>
                  <td className="n">{brl(r.valor, 2)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}

      {nota && <p className="suave" style={{ marginTop: 0 }}>Vendas = valor dos produtos nos pedidos pagos (sem frete e sem cancelados), no horário de Brasília. Só Shopee: TikTok ainda não está ligado. Visitantes, cliques no produto e taxa de conversão a Shopee não libera pela API: esses só no Seller Centre.</p>}
      {p.erros.length > 0 && (
        <details className="suave"><summary>{p.erros.length} número(s) a Shopee não devolveu</summary><ul>{p.erros.map((e) => <li key={e}>{e}</li>)}</ul></details>
      )}
    </>
  );
}
