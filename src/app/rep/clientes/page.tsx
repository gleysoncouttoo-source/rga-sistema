import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { exigirRep, comoRep } from "@/lib/repAuth";
import { brl, dataDia } from "@/lib/formato";

const t = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);

async function salvar(form: FormData) {
  "use server";
  const r = await exigirRep();
  const id = Number(form.get("id") || 0);
  const d = { nome: t(form, "nome", 160), documento: t(form, "documento", 30), cidade: t(form, "cidade", 120), contato: t(form, "contato", 120), observacao: t(form, "observacao", 1000) || null };
  if (d.nome.length < 2) return;
  await comoRep(r, async () => {
    if (id) await db.repCliente.updateMany({ where: { id, representanteId: r.id }, data: d });
    else await db.repCliente.create({ data: { ...d, representanteId: r.id } });
  });
  revalidatePath("/rep/clientes");
}

export default async function ClientesRep({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const r = await exigirRep();
  const q = ((await searchParams).q ?? "").trim();
  const clientes = await db.repCliente.findMany({
    where: { representanteId: r.id, ...(q ? { OR: [{ nome: { contains: q, mode: "insensitive" } }, { cidade: { contains: q, mode: "insensitive" } }] } : {}) },
    include: { pedidos: { where: { status: { not: "cancelado" } }, select: { total: true, criadoEm: true } } },
    orderBy: { nome: "asc" },
  });
  const linhas = clientes.map((c) => ({ ...c, total: c.pedidos.reduce((s, p) => s + p.total, 0), n: c.pedidos.length, ultimo: c.pedidos.reduce<Date | null>((m, p) => (!m || p.criadoEm > m ? p.criadoEm : m), null) })).sort((a, b) => b.total - a.total);
  return (
    <>
      <h1>Meus clientes</h1>
      <p className="suave">Os clientes entram aqui sozinhos quando você faz um pedido. Ordenados por quanto já compraram.</p>
      <form className="linha-form" style={{ marginBottom: 14 }}><label>Buscar<input name="q" defaultValue={q} placeholder="Nome ou cidade" /></label><button className="btn sec">Buscar</button></form>
      <div className="card tabela">
        <table>
          <thead><tr><th>Cliente</th><th className="n">Pedidos</th><th className="n">Comprou</th><th>Último pedido</th><th /></tr></thead>
          <tbody>{linhas.map((c) => (
            <tr key={c.id}>
              <td><b>{c.nome}</b><div className="suave">{[c.cidade, c.documento, c.contato].filter(Boolean).join(" · ")}</div></td>
              <td className="n">{c.n}</td><td className="n">{brl(c.total)}</td><td>{c.ultimo ? dataDia(c.ultimo) : "—"}</td>
              <td className="n">
                <details className="editar-passo"><summary>Editar</summary>
                  <form action={salvar} className="campos" style={{ minWidth: 260 }}>
                    <input type="hidden" name="id" value={c.id} />
                    <label>Nome<input name="nome" defaultValue={c.nome} required /></label>
                    <label>CPF/CNPJ<input name="documento" defaultValue={c.documento} /></label>
                    <label>Cidade<input name="cidade" defaultValue={c.cidade} /></label>
                    <label>Contato<input name="contato" defaultValue={c.contato} /></label>
                    <label className="inteiro">Observação<input name="observacao" defaultValue={c.observacao ?? ""} /></label>
                    <button className="btn peq">Salvar</button>
                  </form>
                </details>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {linhas.length === 0 && <p className="suave">Nenhum cliente ainda.</p>}
      </div>
      <details className="card"><summary><b>+ Cadastrar cliente</b></summary>
        <form action={salvar} className="campos" style={{ marginTop: 12 }}>
          <label>Nome da loja ou cliente<input name="nome" required /></label>
          <label>CPF/CNPJ<input name="documento" /></label>
          <label>Cidade<input name="cidade" /></label>
          <label>Contato<input name="contato" /></label>
          <div className="acoes inteiro"><button className="btn">Cadastrar</button></div>
        </form>
      </details>
    </>
  );
}
