import Link from "next/link";
import Excluir from "@/components/Excluir";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { senhaTemporaria } from "@/lib/rep";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { STATUS_CONTA, TIPOS, lerAjustes, periodo } from "@/lib/rep";
import { brl, dataHora } from "@/lib/formato";
import { avisarLiberado } from "@/lib/repSenha";
import { baseUrl } from "@/lib/baseUrl";
import AreaAtuacao from "@/components/AreaAtuacao";
import { UFS, conflitos, lerAreas, nomeArea, veAvisoArea } from "@/lib/repArea";

async function decidir(form: FormData) {
  "use server";
  const u = await exigir("representantes", "aprovar");
  const id = Number(form.get("id")); const status = String(form.get("status"));
  if (!["ativo", "recusado", "bloqueado"].includes(status)) return;
  const antes = await db.representante.findUniqueOrThrow({ where: { id } });
  const r = await db.representante.update({ where: { id }, data: { status, ...(status === "ativo" ? { aprovadoEm: new Date() } : {}) } });
  await auditar(u.nome, status === "ativo" ? "aprovou representante" : status === "recusado" ? "recusou representante" : "bloqueou representante", r.nome);
  let extra = "";
  if (status === "ativo" && antes.status === "pendente") extra = (await avisarLiberado(r, await baseUrl())) ? " Mandamos um e-mail avisando." : " (O e-mail de aviso não foi; avise pelo WhatsApp.)";
  redirect("/representantes/lista?msg=" + encodeURIComponent(`${r.nome}: ${STATUS_CONTA[status]}.${extra}`));
}

async function excluir(form: FormData) {
  "use server";
  const u = await exigir("representantes", "excluir");
  const id = Number(form.get("id"));
  const r = await db.representante.findUnique({ where: { id }, include: { _count: { select: { pedidos: true } } } });
  if (!r) redirect("/representantes/lista");
  if (r._count.pedidos > 0) redirect("/representantes/lista?erro=" + encodeURIComponent(`${r.nome} tem ${r._count.pedidos} pedido(s). Para não perder o histórico e as comissões, abra o cadastro e mude a situação para Bloqueado.`));
  await db.representante.delete({ where: { id } });
  await auditar(u.nome, "excluiu representante", `${r.nome} (${r.email})`);
  redirect("/representantes/lista?msg=" + encodeURIComponent(`${r.nome} foi excluído.`));
}

async function criar(form: FormData) {
  "use server";
  const u = await exigir("representantes", "criar");
  const email = String(form.get("email") || "").trim().toLowerCase();
  const nome = String(form.get("nome") || "").trim();
  if (nome.length < 3 || !email.includes("@")) redirect("/representantes/lista?erro=" + encodeURIComponent("Informe nome e e-mail."));
  if (await db.representante.findUnique({ where: { email } })) redirect("/representantes/lista?erro=" + encodeURIComponent("Já existe representante com este e-mail."));
  const tmp = senhaTemporaria();
  const r = await db.representante.create({ data: { nome, email, telefone: String(form.get("telefone") || ""), cidade: String(form.get("cidade") || ""), uf: String(form.get("uf") || "").toUpperCase().slice(0, 2), areas: JSON.stringify(lerAreas(String(form.get("areas") ?? ""))), tipo: form.get("tipo") === "cliente" ? "cliente" : "rep", status: "ativo", aprovadoEm: new Date(), trocarSenha: true, senhaHash: await bcrypt.hash(tmp, 10) } });
  await auditar(u.nome, "cadastrou representante", r.nome);
  redirect(`/representantes/lista/${r.id}?senha=${tmp}`);
}

export default async function ListaRepresentantes({ searchParams }: { searchParams: Promise<{ status?: string; tipo?: string; q?: string; uf?: string; msg?: string; erro?: string }> }) {
  const u = await exigir("representantes");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const mes = periodo("mes");
  const ufFiltro = UFS.some(([s]) => s === sp.uf) ? sp.uf! : "";
  const [todos, aj, vendasMes, paraArea, emailsSenha] = await Promise.all([
    db.representante.findMany({
      where: { ...(sp.status ? { status: sp.status } : { status: { not: "recusado" } }), ...(sp.tipo ? { tipo: sp.tipo } : {}), ...(q ? { OR: [{ nome: { contains: q, mode: "insensitive" } }, { cidade: { contains: q, mode: "insensitive" } }, { empresa: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}) },
      include: { _count: { select: { pedidos: true, clientes: true } } },
      orderBy: [{ status: "asc" }, { nome: "asc" }],
    }),
    lerAjustes(),
    db.repPedido.groupBy({ by: ["representanteId"], where: { status: { not: "cancelado" }, criadoEm: { gte: mes.de! } }, _sum: { total: true } }),
    db.representante.findMany({ where: { tipo: "rep", status: { in: ["ativo", "pendente"] } }, select: { id: true, nome: true, status: true, tipo: true, areas: true } }),
    db.repEmail.findMany({ where: { criadoEm: { gte: new Date(Date.now() - 7 * 86_400_000) } }, orderBy: { criadoEm: "desc" }, take: 30 }),
  ]);
  const reps = ufFiltro ? todos.filter((r) => lerAreas(r.areas).some((a) => a.uf === ufFiltro)) : todos;
  // aviso de área repetida: só gestores para cima
  const veArea = veAvisoArea(u);
  const mapaArea = veArea ? conflitos(paraArea) : new Map();
  const pendentesNaArea = reps.filter((r) => r.status === "pendente" && mapaArea.has(r.id));
  const vm = new Map(vendasMes.map((v) => [v.representanteId, v._sum.total ?? 0]));
  const ordem = (s: string) => (s === "pendente" ? 0 : s === "ativo" ? 1 : 2);
  reps.sort((a, b) => ordem(a.status) - ordem(b.status) || (vm.get(b.id) ?? 0) - (vm.get(a.id) ?? 0) || a.nome.localeCompare(b.nome));
  const aprova = pode(u.permissoes, "representantes", "aprovar");
  const apaga = pode(u.permissoes, "representantes", "excluir");
  return (
    <>
      <h1>Representantes</h1>
      {sp.msg && <div className="aviso ok">{sp.msg}</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      {pendentesNaArea.length > 0 && <div className="aviso alerta">⚠ {pendentesNaArea.length === 1 ? "Um cadastro esperando aprovação atua" : `${pendentesNaArea.length} cadastros esperando aprovação atuam`} na mesma área de outro representante: {pendentesNaArea.map((r) => r.nome.split(" ")[0]).join(", ")}. Confira antes de aprovar.</div>}
      <form className="linha-form card" style={{ padding: 12 }}>
        <label>Situação<select name="status" defaultValue={sp.status ?? ""}><option value="">Ativos, pendentes e bloqueados</option>{Object.entries(STATUS_CONTA).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Tipo<select name="tipo" defaultValue={sp.tipo ?? ""}><option value="">Todos</option>{Object.entries(TIPOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Atua no estado<select name="uf" defaultValue={ufFiltro}><option value="">Todos</option>{UFS.map(([s, n]) => <option key={s} value={s}>{s} · {n}</option>)}</select></label>
        <label>Buscar<input name="q" defaultValue={q} placeholder="Nome, cidade, empresa, e-mail" /></label>
        <button className="btn sec">Filtrar</button>
      </form>
      <div className="card tabela">
        <table>
          <thead><tr><th>Nome</th><th>Área de atuação</th><th>Situação</th><th className="n">Comissão</th><th className="n">Pedidos</th><th className="n">Vendido no mês</th><th>Último acesso</th>{(aprova || apaga) && <th />}</tr></thead>
          <tbody>{reps.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/representantes/lista/${r.id}`}><b>{r.nome}</b></Link><div className="suave">{TIPOS[r.tipo]}{r.empresa ? ` · ${r.empresa}` : ""}</div></td>
              <td>
                {(() => { const ar = lerAreas(r.areas); return ar.length ? <div className="area-chips">{ar.slice(0, 4).map((a) => <span key={nomeArea(a)} className="area-chip">{nomeArea(a)}</span>)}{ar.length > 4 && <span className="area-chip">+{ar.length - 4}</span>}</div> : <span className="suave">{r.tipo === "rep" ? "não informada" : "—"}</span>; })()}
                <div className="suave">mora em {r.cidade}{r.uf ? `/${r.uf}` : ""}</div>
                {(mapaArea.get(r.id) ?? []).map((c: { id: number; nome: string; onde: string[] }) => <div key={c.id} style={{ marginTop: 4 }}><span className="selo area-aviso" title={`Os dois atuam em ${c.onde.join(", ")}`}>⚠ mesma área de <Link href={`/representantes/lista/${c.id}`}>{c.nome.split(" ")[0]}</Link>: {c.onde.slice(0, 2).join(", ")}{c.onde.length > 2 ? "…" : ""}</span></div>)}
              </td>
              <td><span className={`selo ${r.status === "ativo" ? "ok" : r.status === "pendente" ? "alerta" : "erro"}`}>{STATUS_CONTA[r.status]}</span></td>
              <td className="n">{(r.comissaoPct ?? aj.comissaoPadrao).toLocaleString("pt-BR")}%{r.comissaoPct == null && <div className="suave">padrão</div>}</td>
              <td className="n">{r._count.pedidos}</td>
              <td className="n">{brl(vm.get(r.id) ?? 0)}</td>
              <td>{r.ultimoAcesso ? dataHora(r.ultimoAcesso) : "—"}</td>
              {(aprova || apaga) && <td className="n">
                <div className="acoes" style={{ justifyContent: "flex-end" }}>
                  {aprova && r.status === "pendente" && <>
                    <form action={decidir}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="ativo" /><button className="btn peq">Aprovar</button></form>
                    <form action={decidir}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="recusado" /><button className="btn sec peq perigo-txt">Recusar</button></form>
                  </>}
                  {apaga && <Excluir acao={excluir} campos={{ id: r.id }} pergunta={`Excluir ${r.nome}? O acesso dele à área do representante é apagado e não dá para desfazer.`} />}
                </div>
              </td>}
            </tr>
          ))}</tbody>
        </table>
        {reps.length === 0 && <p className="suave">Ninguém com esse filtro.</p>}
      </div>
      {pode(u.permissoes, "representantes", "criar") && (
        <details className="card"><summary><b>+ Cadastrar representante ou cliente</b></summary>
          <p className="suave">Ele também pode pedir acesso sozinho em <b>rga-sistema.vercel.app/rep/cadastro</b>. Aqui o acesso já sai liberado, com uma senha temporária que ele troca no primeiro acesso.</p>
          <form action={criar} className="campos">
            <label>Nome<input name="nome" required /></label>
            <label>E-mail (login)<input name="email" type="email" required /></label>
            <label>WhatsApp<input name="telefone" /></label>
            <label>Cidade<input name="cidade" /></label>
            <label>UF<input name="uf" maxLength={2} /></label>
            <AreaAtuacao />
            <label>Tipo<select name="tipo"><option value="rep">Representante</option><option value="cliente">Cliente (compra direto)</option></select></label>
            <div className="acoes inteiro"><button className="btn">Cadastrar e gerar senha</button></div>
          </form>
        </details>
      )}
      <details className="card"><summary><b>E-mails da área do representante (últimos 7 dias)</b>{emailsSenha.some((e) => !e.ok) ? <span className="selo erro" style={{ marginLeft: 8 }}>{emailsSenha.filter((e) => !e.ok).length} não saíram</span> : null}</summary>
        <p className="suave">Inclui cada pedido de &quot;Esqueci minha senha&quot;, mesmo quando o e-mail digitado não tem cadastro ou a conta não está liberada. Se saiu e a pessoa não achou, peça para olhar o spam e a aba Promoções.</p>
        {emailsSenha.length === 0 ? <p className="suave">Nada nos últimos 7 dias.</p> : (
          <div className="tabela"><table>
            <thead><tr><th>Quando</th><th>Para</th><th>Assunto</th><th>Resultado</th><th>Detalhe</th></tr></thead>
            <tbody>{emailsSenha.map((e) => (
              <tr key={e.id}><td>{dataHora(e.criadoEm)}</td><td>{e.para}</td><td>{e.assunto}</td><td><span className={`selo ${e.ok ? "ok" : "erro"}`}>{e.ok ? `Saiu (${e.via})` : "Não saiu"}</span></td><td className="suave">{e.detalhe ?? ""}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </details>
      <p className="suave">Endereço da área para os representantes: <b>https://rga-sistema.vercel.app/rep</b></p>
    </>
  );
}
