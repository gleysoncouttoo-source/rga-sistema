import Link from "next/link";
import { db } from "@/lib/db";
import { exigir } from "@/lib/auth";
import { brl, dataDia } from "@/lib/formato";

export const dynamic = "force-dynamic";

export default async function ClientesRepresentantes({ searchParams }: { searchParams: Promise<{ rep?: string; q?: string; ordem?: string }> }) {
  await exigir("representantes");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const [clientes, reps] = await Promise.all([
    db.repCliente.findMany({
      where: { ...(sp.rep ? { representanteId: Number(sp.rep) } : {}), ...(q ? { OR: [{ nome: { contains: q, mode: "insensitive" } }, { cidade: { contains: q, mode: "insensitive" } }, { documento: { contains: q } }] } : {}) },
      include: { representante: { select: { id: true, nome: true } }, pedidos: { where: { status: { not: "cancelado" } }, select: { total: true, criadoEm: true, numero: true } } },
    }),
    db.representante.findMany({ where: { clientes: { some: {} } }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
  ]);
  const agora = Date.now();
  const linhas = clientes.map((c) => {
    const ultimo = c.pedidos.reduce<Date | null>((m, p) => (!m || p.criadoEm > m ? p.criadoEm : m), null);
    return { ...c, total: c.pedidos.reduce((s, p) => s + p.total, 0), n: c.pedidos.length, ultimo, dias: ultimo ? Math.floor((agora - ultimo.getTime()) / 86_400_000) : null };
  });
  if (sp.ordem === "parados") linhas.sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1)); else if (sp.ordem === "nome") linhas.sort((a, b) => a.nome.localeCompare(b.nome)); else linhas.sort((a, b) => b.total - a.total);
  const parados = linhas.filter((c) => c.dias != null && c.dias > 60).length;
  return (
    <>
      <h1>Clientes dos representantes</h1>
      <p className="suave">Cada loja que um representante atende. Entram sozinhos quando ele faz um pedido. {parados > 0 && <><b>{parados}</b> sem comprar há mais de 60 dias.</>}</p>
      <form className="linha-form card" style={{ padding: 12 }}>
        <label>Representante<select name="rep" defaultValue={sp.rep ?? ""}><option value="">Todos</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}</select></label>
        <label>Ordem<select name="ordem" defaultValue={sp.ordem ?? ""}><option value="">Quem mais comprou</option><option value="parados">Há mais tempo sem comprar</option><option value="nome">Nome</option></select></label>
        <label>Buscar<input name="q" defaultValue={q} placeholder="Nome, cidade, CNPJ" /></label>
        <button className="btn sec">Filtrar</button>
      </form>
      <div className="card tabela">
        <table>
          <thead><tr><th>Cliente</th><th>Representante</th><th className="n">Pedidos</th><th className="n">Comprou</th><th>Último pedido</th></tr></thead>
          <tbody>{linhas.map((c) => (
            <tr key={c.id}>
              <td><b>{c.nome}</b><div className="suave">{[c.cidade, c.documento, c.contato].filter(Boolean).join(" · ")}</div></td>
              <td><Link href={`/representantes/lista/${c.representante.id}`}>{c.representante.nome}</Link></td>
              <td className="n">{c.n}</td><td className="n">{brl(c.total)}</td>
              <td>{c.ultimo ? <>{dataDia(c.ultimo)} <span className={`selo ${c.dias! > 60 ? "alerta" : ""}`}>{c.dias} dias</span></> : "—"}</td>
            </tr>
          ))}</tbody>
        </table>
        {linhas.length === 0 && <p className="suave">Nenhum cliente.</p>}
      </div>
    </>
  );
}
