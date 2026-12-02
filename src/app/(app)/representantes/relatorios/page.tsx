import Link from "next/link";
import { db } from "@/lib/db";
import { exigir } from "@/lib/auth";
import { PERIODOS, filtroData, periodo } from "@/lib/rep";
import { brl, num } from "@/lib/formato";

export const dynamic = "force-dynamic";

export default async function RelatoriosRep({ searchParams }: { searchParams: Promise<{ per?: string }> }) {
  await exigir("representantes");
  const sp = await searchParams;
  const per = periodo(sp.per, "mes");
  const peds = await db.repPedido.findMany({ where: { status: { not: "cancelado" }, ...filtroData(per) }, include: { itens: true, representante: { select: { id: true, nome: true, uf: true } } } });
  const fat = peds.reduce((s, p) => s + p.total, 0), pecas = peds.reduce((s, p) => s + p.pecas, 0), com = peds.reduce((s, p) => s + p.comissaoValor, 0);
  // ranking de representantes
  const rk = new Map<number, { nome: string; pedidos: number; total: number; pecas: number; com: number; clientes: Set<string> }>();
  for (const p of peds) {
    const x = rk.get(p.representanteId) ?? { nome: p.representante.nome, pedidos: 0, total: 0, pecas: 0, com: 0, clientes: new Set<string>() };
    x.pedidos++; x.total += p.total; x.pecas += p.pecas; x.com += p.comissaoValor; x.clientes.add(p.clienteNome.toLowerCase());
    rk.set(p.representanteId, x);
  }
  const ranking = [...rk].sort((a, b) => b[1].total - a[1].total);
  // produtos
  const pr = new Map<string, { nome: string; q: number; v: number }>();
  for (const p of peds) for (const i of p.itens) { const k = i.codigo || i.produtoNome; const x = pr.get(k) ?? { nome: i.produtoNome, q: 0, v: 0 }; x.q += i.quantidade; x.v += i.quantidade * (i.precoUnit ?? 0); pr.set(k, x); }
  const produtos = [...pr].sort((a, b) => b[1].q - a[1].q).slice(0, 15);
  // clientes
  const cl = new Map<string, { nome: string; rep: string; v: number; n: number }>();
  for (const p of peds) { const k = `${p.representanteId}|${p.clienteNome.toLowerCase()}`; const x = cl.get(k) ?? { nome: p.clienteNome, rep: p.representante.nome, v: 0, n: 0 }; x.v += p.total; x.n++; cl.set(k, x); }
  const clientes = [...cl.values()].sort((a, b) => b.v - a.v).slice(0, 15);
  // estados
  const uf = new Map<string, number>();
  for (const p of peds) { const k = p.representante.uf || "—"; uf.set(k, (uf.get(k) ?? 0) + p.total); }
  // evolução 12 meses
  const desde = new Date(); desde.setUTCMonth(desde.getUTCMonth() - 11); desde.setUTCDate(1);
  const todos = await db.repPedido.findMany({ where: { status: { not: "cancelado" }, criadoEm: { gte: desde } }, select: { criadoEm: true, total: true } });
  const meses = new Map<string, { v: number; n: number }>();
  for (let i = 0; i < 12; i++) { const d = new Date(desde); d.setUTCMonth(desde.getUTCMonth() + i); meses.set(d.toISOString().slice(0, 7), { v: 0, n: 0 }); }
  for (const p of todos) { const k = new Date(p.criadoEm.getTime() - 3 * 3_600_000).toISOString().slice(0, 7); const x = meses.get(k); if (x) { x.v += p.total; x.n++; } }
  const maxMes = Math.max(1, ...[...meses.values()].map((m) => m.v));
  const nomeMes = (k: string) => new Date(k + "-15").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
  return (
    <>
      <h1>Relatórios dos representantes</h1>
      <form className="linha-form" style={{ marginBottom: 14 }}>
        <label>Período<select name="per" defaultValue={per.k}>{PERIODOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <button className="btn sec">Ver</button>
      </form>
      <div className="grade">
        <div className="kpi"><div className="r">Vendido · {per.nome}</div><div className="v">{brl(fat)}</div><div className="r">sem cancelados</div></div>
        <div className="kpi"><div className="r">Pedidos</div><div className="v">{peds.length}</div><div className="r">ticket médio {brl(peds.length ? fat / peds.length : 0)}</div></div>
        <div className="kpi"><div className="r">Peças</div><div className="v">{num(pecas)}</div></div>
        <div className="kpi"><div className="r">Comissões</div><div className="v">{brl(com)}</div><div className="r">{fat ? `${num((com / fat) * 100, 1)}% do vendido` : ""}</div></div>
      </div>

      <h2>Ranking de representantes</h2>
      <div className="card tabela">
        <table>
          <thead><tr><th>#</th><th>Representante</th><th className="n">Vendido</th><th className="n">Pedidos</th><th className="n">Ticket médio</th><th className="n">Peças</th><th className="n">Clientes</th><th className="n">Comissão</th></tr></thead>
          <tbody>{ranking.map(([id, r], i) => <tr key={id}><td>{i + 1}º</td><td><Link href={`/representantes/lista/${id}`}>{r.nome}</Link></td><td className="n"><b>{brl(r.total)}</b></td><td className="n">{r.pedidos}</td><td className="n">{brl(r.total / r.pedidos)}</td><td className="n">{num(r.pecas)}</td><td className="n">{r.clientes.size}</td><td className="n">{brl(r.com)}</td></tr>)}</tbody>
        </table>
        {ranking.length === 0 && <p className="suave">Nenhum pedido no período.</p>}
      </div>

      <h2>Vendas por mês (12 meses)</h2>
      <div className="card">
        <div className="rep-barras">{[...meses].map(([k, m]) => <div key={k} className="rb" title={`${brl(m.v)} · ${m.n} pedido(s)`}><span className="rb-v">{m.v ? brl(m.v, 0) : ""}</span><span className="rb-b" style={{ height: `${(m.v / maxMes) * 100}%` }} /><span className="rb-m">{nomeMes(k)}</span></div>)}</div>
      </div>

      <div className="grade-2">
        <div>
          <h2>Produtos mais pedidos</h2>
          <div className="card tabela"><table><thead><tr><th>Produto</th><th className="n">Peças</th><th className="n">Valor</th></tr></thead>
            <tbody>{produtos.map(([k, p]) => <tr key={k}><td>{p.nome}<div className="suave">{k !== p.nome ? k : ""}</div></td><td className="n">{num(p.q)}</td><td className="n">{brl(p.v)}</td></tr>)}</tbody></table>
            {produtos.length === 0 && <p className="suave">—</p>}</div>
        </div>
        <div>
          <h2>Maiores clientes</h2>
          <div className="card tabela"><table><thead><tr><th>Cliente</th><th className="n">Pedidos</th><th className="n">Comprou</th></tr></thead>
            <tbody>{clientes.map((c, i) => <tr key={i}><td>{c.nome}<div className="suave">{c.rep}</div></td><td className="n">{c.n}</td><td className="n">{brl(c.v)}</td></tr>)}</tbody></table>
            {clientes.length === 0 && <p className="suave">—</p>}</div>
          <h2>Por estado (UF do representante)</h2>
          <div className="card tabela"><table><tbody>{[...uf].sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k}><td>{k}</td><td className="n">{brl(v)}</td></tr>)}</tbody></table></div>
        </div>
      </div>
    </>
  );
}
