import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { STATUS_CONTA, STATUS_COMISSAO, TIPOS, classeStatus, lerAjustes, nomeStatus, senhaTemporaria } from "@/lib/rep";
import { brl, dataDia, dataHora } from "@/lib/formato";
import AreaAtuacao from "@/components/AreaAtuacao";
import { cruzamento, lerAreas, veAvisoArea } from "@/lib/repArea";
import { pedirRedefinicaoDetalhe } from "@/lib/repSenha";
import { baseUrl } from "@/lib/baseUrl";

const txt = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const numOuNull = (f: FormData, k: string) => { const s = txt(f, k).replace(",", "."); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : null; };

async function salvar(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const email = txt(form, "email", 190).toLowerCase();
  const outro = await db.representante.findFirst({ where: { email, id: { not: id } } });
  if (outro) redirect(`/representantes/lista/${id}?erro=${encodeURIComponent("Este e-mail já é de outro representante.")}`);
  const status = txt(form, "status");
  const minT = numOuNull(form, "minimoTotal"), minI = numOuNull(form, "minimoItem");
  const antes = await db.representante.findUniqueOrThrow({ where: { id } });
  await db.representante.update({ where: { id }, data: {
    nome: txt(form, "nome", 120), email, telefone: txt(form, "telefone", 40), documento: txt(form, "documento", 30), empresa: txt(form, "empresa", 120), core: txt(form, "core", 40),
    cidade: txt(form, "cidade", 80), uf: txt(form, "uf", 2).toUpperCase(), regiao: txt(form, "regiao"), areas: JSON.stringify(lerAreas(String(form.get("areas") ?? ""))), tipo: txt(form, "tipo") === "cliente" ? "cliente" : "rep",
    ...(STATUS_CONTA[status] && pode(u.permissoes, "representantes", "aprovar") ? { status, ...(status === "ativo" && !antes.aprovadoEm ? { aprovadoEm: new Date() } : {}) } : {}),
    comissaoPct: numOuNull(form, "comissaoPct"), descontoPct: numOuNull(form, "descontoPct") || null,
    condModo: ["geral", "proprio", "adicional"].includes(txt(form, "condModo")) ? txt(form, "condModo") : "geral", condTexto: txt(form, "condTexto", 20000) || null,
    prazoEntrega: txt(form, "prazoEntrega", 120) || null, minimoItem: minI != null && minI > 0 ? Math.round(minI) : null, minimoTotal: minT != null && minT >= 0 ? Math.round(minT) : null,
    observacao: txt(form, "observacao", 2000) || null,
  } });
  await auditar(u.nome, "editou representante", txt(form, "nome"));
  redirect(`/representantes/lista/${id}?ok=1`);
}

async function novaSenha(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const tmp = senhaTemporaria();
  const r = await db.representante.update({ where: { id }, data: { senhaHash: await bcrypt.hash(tmp, 10), trocarSenha: true, tentativas: 0, bloqueadoAte: null } });
  await db.repSessao.deleteMany({ where: { representanteId: id } });
  await auditar(u.nome, "gerou senha temporária de representante", r.nome);
  redirect(`/representantes/lista/${id}?senha=${tmp}`);
}

async function mandarCodigo(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const r = await db.representante.findUniqueOrThrow({ where: { id } });
  const res = await pedirRedefinicaoDetalhe(r.email, await baseUrl());
  await auditar(u.nome, "mandou código de senha nova para representante", r.nome);
  const chave = res.r === "falhou" ? "erro" : "msgEmail";
  redirect(`/representantes/lista/${id}?${chave}=${encodeURIComponent(`Código de senha nova: ${res.motivo}.`)}`);
}

export default async function Representante({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erro?: string; senha?: string; msgEmail?: string }> }) {
  const u = await exigir("representantes");
  const edita = pode(u.permissoes, "representantes", "editar");
  const id = Number((await params).id) || 0;
  const sp = await searchParams;
  const [r, aj] = await Promise.all([
    db.representante.findUnique({ where: { id }, include: { pedidos: { orderBy: { numero: "desc" }, take: 100 }, clientes: { include: { pedidos: { where: { status: { not: "cancelado" } }, select: { total: true } } } } } }),
    lerAjustes(),
  ]);
  if (!r) notFound();
  const emails = await db.repEmail.findMany({ where: { para: r.email }, orderBy: { criadoEm: "desc" }, take: 10 });
  // aviso de área repetida: só gestores para cima
  const areas = lerAreas(r.areas);
  const mesmaArea = veAvisoArea(u) && r.tipo === "rep" && areas.length
    ? (await db.representante.findMany({ where: { tipo: "rep", status: { in: ["ativo", "pendente"] }, id: { not: r.id } }, select: { id: true, nome: true, status: true, areas: true }, orderBy: { nome: "asc" } }))
        .map((o) => ({ ...o, onde: cruzamento(areas, lerAreas(o.areas)) })).filter((o) => o.onde.length)
    : [];
  const validos = r.pedidos.filter((p) => p.status !== "cancelado");
  const vendido = validos.reduce((s, p) => s + p.total, 0);
  const com = (st: string) => r.pedidos.filter((p) => p.comissaoStatus === st).reduce((s, p) => s + p.comissaoValor, 0);
  const clientes = r.clientes.map((c) => ({ ...c, total: c.pedidos.reduce((s, p) => s + p.total, 0), n: c.pedidos.length })).sort((a, b) => b.total - a.total);
  const zap = r.telefone.replace(/\D/g, "");
  return (
    <>
      <div className="topo">
        <h1 style={{ margin: 0 }}>{r.nome} <span className={`selo ${r.status === "ativo" ? "ok" : r.status === "pendente" ? "alerta" : "erro"}`}>{STATUS_CONTA[r.status]}</span></h1>
        <div className="acoes">{zap && <a className="btn sec peq" href={`https://wa.me/${zap.startsWith("55") ? zap : "55" + zap}`} target="_blank" rel="noreferrer">WhatsApp</a>}<Link className="btn sec peq" href="/representantes/lista">Voltar</Link></div>
      </div>
      {sp.ok && <div className="aviso ok">Salvo.</div>}
      {sp.msgEmail && <div className="aviso ok">{sp.msgEmail}</div>}
      {mesmaArea.length > 0 && <div className="aviso alerta">⚠ <b>Outro representante atua na mesma área.</b>{r.status !== "ativo" && r.status !== "pendente" && " (este cadastro não está ativo, mas a área bate)"}<ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{mesmaArea.map((c) => <li key={c.id}><Link href={`/representantes/lista/${c.id}`}><b>{c.nome}</b></Link>{c.status === "pendente" ? " (esperando aprovação)" : ""} — {c.onde.join(", ")}</li>)}</ul></div>}
      {r.tipo === "rep" && areas.length === 0 && <div className="aviso alerta">Área de atuação não informada. Preencha em Cadastro e condições, lá embaixo, para o sistema avisar quando dois representantes atuam no mesmo lugar.</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      {sp.senha && <div className="aviso alerta">Senha temporária: <b style={{ fontSize: "1.1rem", letterSpacing: ".05em" }}>{sp.senha}</b> — mande para {r.nome.split(" ")[0]} (login: {r.email}). No primeiro acesso ele cria a senha dele. Endereço: https://rga-sistema.vercel.app/rep</div>}
      <div className="grade">
        <div className="kpi"><div className="r">Vendido (sem cancelados)</div><div className="v">{brl(vendido)}</div><div className="r">{validos.length} pedido(s){validos.length ? ` · ticket ${brl(vendido / validos.length)}` : ""}</div></div>
        <div className="kpi"><div className="r">Comissão a pagar</div><div className="v">{brl(com("a_pagar"))}</div><div className="r">prevista {brl(com("prevista"))}</div></div>
        <div className="kpi"><div className="r">Comissão paga</div><div className="v">{brl(com("paga"))}</div></div>
        <div className="kpi"><div className="r">Clientes</div><div className="v">{r.clientes.length}</div><div className="r">último acesso {r.ultimoAcesso ? dataHora(r.ultimoAcesso) : "—"}</div></div>
      </div>

      <h2>Pedidos</h2>
      <div className="card tabela">
        <table>
          <thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th className="n">Total</th><th>Situação</th><th className="n">Comissão</th></tr></thead>
          <tbody>{r.pedidos.map((p) => <tr key={p.id}><td><Link href={`/representantes/pedidos/${p.numero}`}>#{p.numero}</Link></td><td>{dataDia(p.criadoEm)}</td><td>{p.clienteNome}</td><td className="n">{brl(p.total)}</td><td><span className={`selo ${classeStatus(p.status)}`}>{nomeStatus(p.status)}</span></td><td className="n">{brl(p.comissaoValor)}<div className="suave">{STATUS_COMISSAO[p.comissaoStatus]}</div></td></tr>)}</tbody>
        </table>
        {r.pedidos.length === 0 && <p className="suave">Nenhum pedido ainda.</p>}
      </div>

      <h2>Clientes</h2>
      <div className="card tabela">
        <table>
          <thead><tr><th>Cliente</th><th>Cidade</th><th className="n">Pedidos</th><th className="n">Comprou</th></tr></thead>
          <tbody>{clientes.map((c) => <tr key={c.id}><td><b>{c.nome}</b><div className="suave">{[c.documento, c.contato].filter(Boolean).join(" · ")}</div></td><td>{c.cidade}</td><td className="n">{c.n}</td><td className="n">{brl(c.total)}</td></tr>)}</tbody>
        </table>
        {clientes.length === 0 && <p className="suave">Nenhum cliente ainda.</p>}
      </div>

      <h2>Cadastro e condições</h2>
      <form action={salvar} className="card campos">
        <input type="hidden" name="id" value={r.id} />
        <label>Nome<input name="nome" defaultValue={r.nome} required disabled={!edita} /></label>
        <label>E-mail (login)<input name="email" type="email" defaultValue={r.email} required disabled={!edita} /></label>
        <label>WhatsApp<input name="telefone" defaultValue={r.telefone} disabled={!edita} /></label>
        <label>CPF/CNPJ<input name="documento" defaultValue={r.documento} disabled={!edita} /></label>
        <label>Empresa<input name="empresa" defaultValue={r.empresa} disabled={!edita} /></label>
        <label>CORE<input name="core" defaultValue={r.core} disabled={!edita} /></label>
        <label>Cidade<input name="cidade" defaultValue={r.cidade} disabled={!edita} /></label>
        <label>UF<input name="uf" defaultValue={r.uf} maxLength={2} disabled={!edita} /></label>
        <AreaAtuacao inicial={areas} desativado={!edita} />
        <label className="inteiro">Observação sobre a área<input name="regiao" defaultValue={r.regiao} disabled={!edita} /></label>
        <label>Tipo<select name="tipo" defaultValue={r.tipo} disabled={!edita}>{Object.entries(TIPOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Situação<select name="status" defaultValue={r.status} disabled={!edita || !pode(u.permissoes, "representantes", "aprovar")}>{Object.entries(STATUS_CONTA).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Comissão (%)<input name="comissaoPct" inputMode="decimal" defaultValue={r.comissaoPct?.toString().replace(".", ",") ?? ""} placeholder={`padrão ${aj.comissaoPadrao}%`} disabled={!edita} /></label>
        <label>Desconto em todos os preços (%)<input name="descontoPct" inputMode="decimal" defaultValue={r.descontoPct?.toString().replace(".", ",") ?? ""} placeholder="ex.: 5 ou -3 (acréscimo)" disabled={!edita} /></label>
        <label>Prazo de entrega próprio<input name="prazoEntrega" defaultValue={r.prazoEntrega ?? ""} placeholder="segue o do produto" disabled={!edita} /></label>
        <label>Mínimo por item (un.)<input name="minimoItem" inputMode="numeric" defaultValue={r.minimoItem ?? ""} placeholder="segue o do produto" disabled={!edita} /></label>
        <label>Pedido mínimo total (peças)<input name="minimoTotal" inputMode="numeric" defaultValue={r.minimoTotal ?? ""} placeholder={`padrão ${aj.minimoTotal}`} disabled={!edita} /></label>
        <label>Condições comerciais<select name="condModo" defaultValue={r.condModo} disabled={!edita}><option value="geral">Usar as condições gerais</option><option value="adicional">Gerais + texto abaixo</option><option value="proprio">Só o texto abaixo</option></select></label>
        <label className="inteiro">Texto das condições deste representante<textarea name="condTexto" rows={3} defaultValue={r.condTexto ?? ""} disabled={!edita} /></label>
        <label className="inteiro">Observação interna (ele não vê)<textarea name="observacao" rows={2} defaultValue={r.observacao ?? ""} disabled={!edita} /></label>
        {edita && <div className="acoes inteiro"><button className="btn">Salvar</button></div>}
      </form>
      <p className="suave">Cadastro em {dataHora(r.criadoEm)}{r.aprovadoEm ? ` · aprovado em ${dataHora(r.aprovadoEm)}` : ""}{r.siteId ? ` · veio da área antiga do site (id ${r.siteId})` : ""}</p>
      {edita && (
        <div className="acoes" style={{ flexWrap: "wrap" }}>
          <form action={mandarCodigo}><input type="hidden" name="id" value={r.id} /><button className="btn sec peq">Mandar código de senha nova por e-mail</button></form>
          <form action={novaSenha}><input type="hidden" name="id" value={r.id} /><button className="btn sec peq">Gerar senha temporária (esqueceu a senha)</button></form>
        </div>
      )}
      <h2 style={{ marginTop: 24 }}>E-mails para {r.email}</h2>
      {emails.length === 0 ? <p className="suave">Nenhum e-mail registrado ainda (o registro começou em 10/12/2026).</p> : (
        <div className="card tabela"><table>
          <thead><tr><th>Quando</th><th>Assunto</th><th>Resultado</th><th>Detalhe</th></tr></thead>
          <tbody>{emails.map((e) => (
            <tr key={e.id}><td>{dataHora(e.criadoEm)}</td><td>{e.assunto}</td><td><span className={`selo ${e.ok ? "ok" : "erro"}`}>{e.ok ? `Saiu (${e.via})` : "Não saiu"}</span></td><td className="suave">{e.detalhe ?? ""}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
