import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { CONDICOES, STATUS_PEDIDO, STATUS_COMISSAO, TIPOS, classeStatus, comissaoPara, nomeCondicao, nomeStatus, statusValido } from "@/lib/rep";
import { mudarStatus, lancarEmVendas } from "@/lib/repPedidos";
import { brl, dataDia, dataHora } from "@/lib/formato";
import { dia } from "@/lib/datas";
import Imprimir from "@/components/Imprimir";
import NotaFiscal from "@/components/rep/NotaFiscal";
import { anexarNota, excluirNota, notasDoPedido } from "@/lib/repNotas";
import { baseUrl } from "@/lib/baseUrl";
import BotaoEnviando from "@/components/BotaoEnviando";
import { STATUS_NFE, baseDaComissao, cancelarNota, classeNfe, conferirNota, nomeAmbiente, recalcularComissao } from "@/lib/nfe";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(/\./g, "").replace(",", "."); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const volta = (n: number, msg?: string) => redirect(`/representantes/pedidos/${n}${msg ? `?msg=${encodeURIComponent(msg)}` : ""}`);

async function acaoStatus(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const p = await db.repPedido.findUniqueOrThrow({ where: { id } });
  const status = String(form.get("status") || "");
  if (!statusValido(status)) volta(p.numero, "Situação inválida.");
  const prev = String(form.get("previsaoEntrega") || "");
  await db.repPedido.update({ where: { id }, data: {
    previsaoEntrega: /^\d{4}-\d{2}-\d{2}$/.test(prev) ? dia(prev) : null,
    notaFiscal: String(form.get("notaFiscal") || "").trim() || null, rastreio: String(form.get("rastreio") || "").trim() || null,
  } });
  const avisos = await mudarStatus(id, status as "recebido", u.nome, { nota: String(form.get("nota") || "").trim() || undefined, resposta: String(form.get("resposta") ?? "").trim() || null, lancarVenda: form.get("lancarVenda") === "1" });
  volta(p.numero, ["Salvo.", ...avisos].join(" "));
}

async function acaoNota(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const p = await db.repPedido.findUniqueOrThrow({ where: { id } });
  const arquivos = form.getAll("arquivos").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  const r = await anexarNota(id, arquivos, { numero: String(form.get("nfNumero") || ""), chave: String(form.get("nfChave") || ""), avisar: form.get("avisar") === "1" }, u.nome, await baseUrl());
  if ("erro" in r) volta(p.numero, `Nota não enviada: ${r.erro}`);
  else volta(p.numero, ["Nota fiscal anexada.", r.mudouStatus ? "Pedido marcado como Faturado." : "", r.avisou ? "Representante avisado por e-mail." : ""].filter(Boolean).join(" "));
}

async function acaoNotaExcluir(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const numero = await excluirNota(Number(form.get("notaId")), u.nome);
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: Number(form.get("id")) } });
  volta(p.numero, numero ? "Arquivo da nota excluído." : "Arquivo não encontrado.");
}

async function acaoNfeConferir(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const n = await conferirNota(Number(form.get("nfeId")), u.nome, await baseUrl());
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: Number(form.get("id")) } });
  volta(p.numero, !n ? "Nota não encontrada." : n.status === "processando" ? "A SEFAZ ainda está processando. Confira de novo em alguns segundos." : n.status === "autorizado" ? `Nota nº ${n.numero} autorizada.` : `Nota não enviada: ${n.mensagem ?? "recusada"}`);
}

async function acaoNfeCancelar(form: FormData) {
  "use server";
  const u = await exigir("representantes", "aprovar");
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: Number(form.get("id")) } });
  const r = await cancelarNota(Number(form.get("nfeId")), String(form.get("justificativa") || ""), u.nome);
  const depois = await db.repPedido.findUniqueOrThrow({ where: { id: p.id } });
  volta(p.numero, "erro" in r ? `Nota não enviada: cancelamento recusado: ${r.erro}` : `Nota cancelada na SEFAZ.${depois.comissaoStatus === "paga" ? " Atenção: a comissão deste pedido já estava paga e não foi mexida." : ""}`);
}

async function acaoLancar(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const p = await db.repPedido.findUniqueOrThrow({ where: { id } });
  const r = await lancarEmVendas(id, u.nome);
  volta(p.numero, r.vendaId ? `Lançado em Vendas como venda #${r.vendaId}.${r.fora.length ? ` Fora: ${r.fora.join(", ")}.` : ""}` : "Nenhum item é produto do sistema; nada foi lançado em Vendas.");
}

async function acaoItens(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const id = Number(form.get("id"));
  const p = await db.repPedido.findUniqueOrThrow({ where: { id }, include: { itens: true } });
  for (const i of p.itens) {
    const q = num(form.get(`q_${i.id}`)), pr = num(form.get(`p_${i.id}`));
    if (q != null && q <= 0) { await db.repPedidoItem.delete({ where: { id: i.id } }); continue; }
    if ((q != null && q !== i.quantidade) || pr !== i.precoUnit) await db.repPedidoItem.update({ where: { id: i.id }, data: { quantidade: q != null ? Math.round(q) : i.quantidade, precoUnit: pr } });
  }
  const its = await db.repPedidoItem.findMany({ where: { pedidoId: id } });
  const total = r2(its.reduce((s, i) => s + i.quantidade * (i.precoUnit ?? 0), 0));
  const cond = String(form.get("condicao") || p.condicao || "");
  await db.repPedido.update({ where: { id }, data: { total, pecas: its.reduce((s, i) => s + i.quantidade, 0), condicao: CONDICOES.some((c) => c[0] === cond) ? cond : p.condicao } });
  await recalcularComissao(id);
  await db.configuracao.deleteMany({ where: { chave: `nfeRascunho:${id}` } });
  await db.repPedidoEvento.create({ data: { pedidoId: id, status: p.status, por: u.nome, nota: `Itens ajustados pela R.G.A (total ${brl(p.total)} → ${brl(total)})` } });
  await auditar(u.nome, "ajustou itens de pedido de representante", `#${p.numero}`);
  volta(p.numero, "Itens ajustados." + (p.pedidoVendaId ? " Atenção: a venda já lançada em Vendas não muda sozinha." : ""));
}

async function acaoComissao(form: FormData) {
  "use server";
  const u = await exigir("representantes", "aprovar");
  const id = Number(form.get("id"));
  const p = await db.repPedido.findUniqueOrThrow({ where: { id } });
  const pct = num(form.get("pct"));
  const op = String(form.get("op") || "");
  const data: Record<string, unknown> = {};
  if (pct != null && pct >= 0 && pct <= 100) { data.comissaoPct = pct; data.comissaoValor = r2((baseDaComissao(p) * pct) / 100); }
  if (op === "pagar") { data.comissaoStatus = "paga"; data.comissaoPagaEm = new Date(); }
  if (op === "desfazer") { data.comissaoStatus = comissaoPara(p.status, "prevista"); data.comissaoPagaEm = null; }
  await db.repPedido.update({ where: { id }, data });
  await auditar(u.nome, "alterou comissão de representante", `pedido #${p.numero}${op === "pagar" ? " (paga)" : ""}`);
  volta(p.numero, "Comissão salva.");
}

export default async function PedidoRepAdm({ params, searchParams }: { params: Promise<{ numero: string }>; searchParams: Promise<{ msg?: string }> }) {
  const u = await exigir("representantes");
  const edita = pode(u.permissoes, "representantes", "editar");
  const aprova = pode(u.permissoes, "representantes", "aprovar");
  const { numero } = await params;
  const sp = await searchParams;
  const p = await db.repPedido.findUnique({ where: { numero: Number(numero) || 0 }, include: { itens: true, eventos: { orderBy: { criadoEm: "asc" } }, representante: true, cliente: true } });
  if (!p) notFound();
  const venda = p.pedidoVendaId ? await db.pedidoVenda.findUnique({ where: { id: p.pedidoVendaId }, select: { id: true, status: true, situacao: true } }) : null;
  const r = p.representante;
  const notas = await notasDoPedido(p.id);
  const nfes = await db.notaFiscal.findMany({ where: { pedidoId: p.id }, orderBy: { id: "desc" }, select: { id: true, ambiente: true, status: true, numero: true, serie: true, valorTotal: true, mensagem: true, criadoEm: true, por: true, justificativa: true } });
  const antesDeFaturar = ["recebido", "em_analise", "aprovado", "em_producao"].includes(p.status);
  return (
    <>
      <div className="topo">
        <h1 style={{ margin: 0 }}>Pedido #{p.numero} <span className={`selo ${classeStatus(p.status)}`}>{nomeStatus(p.status)}</span></h1>
        <div className="acoes sem-print"><Imprimir /><Link className="btn sec peq" href="/representantes">Voltar</Link></div>
      </div>
      {sp.msg && <div className={`aviso ${sp.msg.startsWith("Nota não enviada") ? "erro" : "ok"}`}>{sp.msg}</div>}
      <div className="grade">
        <div className="kpi"><div className="r">{TIPOS[r.tipo]}</div><div style={{ fontWeight: 700 }}><Link href={`/representantes/lista/${r.id}`}>{r.nome}</Link></div><div className="r">{r.telefone && <a href={`https://wa.me/55${r.telefone.replace(/\D/g, "").replace(/^55/, "")}`} target="_blank" rel="noreferrer">{r.telefone}</a>} · {r.cidade}/{r.uf}</div></div>
        <div className="kpi"><div className="r">Cliente</div><div style={{ fontWeight: 700 }}>{p.clienteNome}</div><div className="r">{[p.clienteDocumento, p.clienteCidade, p.clienteContato].filter(Boolean).join(" · ")}</div></div>
        <div className="kpi"><div className="r">Total · {nomeCondicao(p.condicao) || "sem condição"}</div><div className="v">{brl(p.total)}</div><div className="r">{p.pecas} peças · feito em {dataHora(p.criadoEm)}{p.descontoPct ? ` · desconto ${p.descontoPct}%` : ""}</div></div>
        <div className="kpi"><div className="r">Comissão {p.comissaoPct.toLocaleString("pt-BR")}%</div><div className="v">{brl(p.comissaoValor)}</div><div className="r">{STATUS_COMISSAO[p.comissaoStatus]}{p.comissaoPagaEm ? ` em ${dataDia(p.comissaoPagaEm)}` : ""} · sobre {p.valorFaturado != null ? `a nota (${brl(p.valorFaturado)})` : "o pedido"}</div></div>
      </div>

      <div className="card tabela">
        <table>
          <thead><tr><th>Produto</th><th className="n">Qtd.</th><th className="n">Preço</th><th className="n">Total</th></tr></thead>
          <tbody>{p.itens.map((i) => <tr key={i.id}><td>{i.produtoNome}<div className="suave">{[i.codigo, i.variacao].filter(Boolean).join(" · ")}</div></td><td className="n">{i.quantidade}</td><td className="n">{brl(i.precoUnit)}</td><td className="n">{i.precoUnit != null ? brl(i.precoUnit * i.quantidade) : "—"}</td></tr>)}</tbody>
        </table>
        {p.observacoes && <p className="motivo"><b>Observações do representante:</b> {p.observacoes}</p>}
        {edita && (
          <details className="editar sem-print" style={{ marginTop: 10 }}><summary>Ajustar itens, preços ou condição</summary>
            <form action={acaoItens}>
              <input type="hidden" name="id" value={p.id} />
              <table><tbody>{p.itens.map((i) => <tr key={i.id}><td>{i.produtoNome} <span className="suave">{i.codigo}</span></td><td className="n"><input name={`q_${i.id}`} defaultValue={i.quantidade} inputMode="numeric" style={{ width: 90, textAlign: "right" }} aria-label="Quantidade" /></td><td className="n"><input name={`p_${i.id}`} defaultValue={i.precoUnit?.toFixed(2).replace(".", ",") ?? ""} inputMode="decimal" style={{ width: 100, textAlign: "right" }} aria-label="Preço" /></td></tr>)}</tbody></table>
              <div className="linha-form" style={{ marginTop: 8 }}>
                <label>Condição<select name="condicao" defaultValue={p.condicao ?? ""}>{CONDICOES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                <button className="btn">Salvar itens</button>
              </div>
              <p className="suave">Quantidade 0 tira o item. O total e a comissão são recalculados.</p>
            </form>
          </details>
        )}
      </div>

      {edita && (
        <div className="card sem-print">
          <h2 style={{ marginTop: 0 }}>Mudar situação</h2>
          <form action={acaoStatus} className="campos">
            <input type="hidden" name="id" value={p.id} />
            <label>Situação<select name="status" defaultValue={p.status}>{STATUS_PEDIDO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Previsão de entrega<input type="date" name="previsaoEntrega" defaultValue={p.previsaoEntrega ? p.previsaoEntrega.toISOString().slice(0, 10) : ""} /></label>
            <label>Nota fiscal<input name="notaFiscal" defaultValue={p.notaFiscal ?? ""} /></label>
            <label>Rastreio / transportadora<input name="rastreio" defaultValue={p.rastreio ?? ""} /></label>
            <label className="inteiro">Recado para o representante (ele vê no pedido)<textarea name="resposta" rows={2} defaultValue={p.resposta ?? ""} /></label>
            <label className="inteiro">Anotação no histórico (opcional)<input name="nota" placeholder="Ex.: crédito aprovado, aguardando pagamento…" /></label>
            {!p.pedidoVendaId && <label className="chk inteiro"><input type="checkbox" name="lancarVenda" value="1" defaultChecked /> Ao aprovar, lançar em Vendas (separa o estoque, programa a produção e as compras)</label>}
            <div className="acoes inteiro"><button className="btn destaque">Salvar</button></div>
          </form>
        </div>
      )}

      {(aprova || nfes.length > 0) && (
        <div className="card" id="nfe">
          <div className="topo" style={{ marginBottom: 8 }}>
            <h2 style={{ margin: 0 }}>NF-e emitida pelo sistema</h2>
            {aprova && p.status !== "cancelado" && <Link className="btn destaque peq sem-print" href={`/representantes/pedidos/${p.numero}/nfe`}>{nfes.some((n) => n.ambiente === "producao" && n.status === "autorizado") ? "Emitir outra nota" : "Emitir NF-e"}</Link>}
          </div>
          {!nfes.length ? <p className="suave" style={{ margin: 0 }}>Nenhuma nota emitida por aqui ainda. Os dados do cliente e dos produtos já vêm preenchidos do pedido.</p> : (
            <ul className="nfe-lista">{nfes.map((n) => (
              <li key={n.id}>
                <div>
                  <span className={`selo ${classeNfe(n.status)}`}>{STATUS_NFE[n.status]}</span>{" "}
                  <b>{n.numero ? `Nº ${n.numero}${n.serie ? ` série ${n.serie}` : ""}` : "Sem número"}</b> · {brl(n.valorTotal)}
                  {n.ambiente !== "producao" && <span className="selo alerta" style={{ marginLeft: 6 }}>TESTE</span>}
                  <div className="suave">{dataHora(n.criadoEm)} · {n.por} · {nomeAmbiente(n.ambiente)}</div>
                  {n.mensagem && n.status !== "autorizado" && <div className={n.status === "erro" ? "erro-txt" : "suave"}>{n.mensagem}</div>}
                  {n.justificativa && <div className="suave">Motivo do cancelamento: {n.justificativa}</div>}
                </div>
                <div className="acoes sem-print">
                  {n.status === "autorizado" && <><a className="btn sec peq" href={`/representantes/notas/arquivo/${n.id}/pdf`} target="_blank" rel="noreferrer">DANFE</a><a className="btn sec peq" href={`/representantes/notas/arquivo/${n.id}/xml`} download>XML</a></>}
                  {n.status === "processando" && edita && <form action={acaoNfeConferir}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="nfeId" value={n.id} /><BotaoEnviando className="btn peq" enviando="Conferindo…">Conferir</BotaoEnviando></form>}
                  {n.status === "erro" && aprova && <Link className="btn sec peq" href={`/representantes/pedidos/${p.numero}/nfe`}>Corrigir e emitir de novo</Link>}
                </div>
                {n.status === "autorizado" && aprova && (
                  <details className="editar sem-print" style={{ flexBasis: "100%" }}><summary>Cancelar esta nota</summary>
                    <form action={acaoNfeCancelar} className="linha-form">
                      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="nfeId" value={n.id} />
                      <label style={{ flex: "3 1 260px" }}>Motivo (15 letras ou mais)<input name="justificativa" minLength={15} maxLength={255} required placeholder="Ex.: pedido cancelado pelo cliente antes do envio" /></label>
                      <BotaoEnviando className="btn perigo" enviando="Cancelando…">Cancelar na SEFAZ</BotaoEnviando>
                    </form>
                    <p className="suave">Na maioria dos estados dá para cancelar até 24 horas depois de autorizada.{n.ambiente === "producao" ? " O pedido volta para Aprovado, a nota sai da Área do representante e a comissão volta a ser sobre o pedido." : ""}</p>
                  </details>
                )}
              </li>
            ))}</ul>
          )}
        </div>
      )}

      {(edita || notas.length > 0) && (
        <div className="card">
          {notas.length > 0 ? <NotaFiscal notas={notas} excluir={edita ? acaoNotaExcluir : undefined} pedidoId={p.id} /> : <h2 style={{ marginTop: 0 }}>Nota fiscal</h2>}
          {edita && (
            <form action={acaoNota} className="campos sem-print" style={{ marginTop: notas.length ? 14 : 0 }}>
              <input type="hidden" name="id" value={p.id} />
              <label className="inteiro">{notas.length ? "Enviar mais um arquivo" : "PDF (DANFE) e/ou XML da nota"} <span className="suave">(pode escolher os dois juntos, até 4 MB cada)</span>
                <input type="file" name="arquivos" accept=".pdf,.xml,application/pdf,text/xml,application/xml" multiple required />
              </label>
              <label>Número da nota <span className="suave">(opcional)</span><input name="nfNumero" inputMode="numeric" maxLength={12} autoComplete="off" /></label>
              <label>Chave de acesso <span className="suave">(opcional, 44 números)</span><input name="nfChave" inputMode="numeric" maxLength={60} autoComplete="off" /></label>
              <p className="suave inteiro" style={{ margin: 0 }}>Com o XML, o número e a chave entram sozinhos.{antesDeFaturar ? " Ao enviar, o pedido passa para Faturado." : ""} Só {r.nome} vê e baixa a nota na Área do representante.</p>
              <label className="chk inteiro"><input type="checkbox" name="avisar" value="1" defaultChecked /> Avisar {r.tipo === "cliente" ? "o cliente" : "o representante"} por e-mail{r.email ? ` (${r.email})` : ""}</label>
              <div className="acoes inteiro"><button className="btn destaque">Enviar nota</button></div>
            </form>
          )}
        </div>
      )}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Venda no sistema</h2>
        {venda ? <p>Lançado como <Link href={`/vendas/${venda.id}`}>venda #{venda.id}</Link> · {venda.status}{venda.situacao ? ` · ${venda.situacao}` : ""}. Cancelar aqui cancela a venda; Enviado/Entregue dá baixa no estoque.</p>
          : <><p className="suave">Ainda não lançado em Vendas.</p>{edita && <form action={acaoLancar}><input type="hidden" name="id" value={p.id} /><button className="btn sec peq">Lançar em Vendas agora</button></form>}</>}
      </div>

      {aprova && (
        <div className="card sem-print">
          <h2 style={{ marginTop: 0 }}>Comissão</h2>
          <div className="linha-form">
            <form action={acaoComissao} className="linha-form" style={{ flex: "1 1 300px" }}>
              <input type="hidden" name="id" value={p.id} />
              <label>% deste pedido<input name="pct" defaultValue={p.comissaoPct.toString().replace(".", ",")} inputMode="decimal" /></label>
              <button className="btn sec">Salvar %</button>
            </form>
            <form action={acaoComissao}>
              <input type="hidden" name="id" value={p.id} />
              <input type="hidden" name="op" value={p.comissaoStatus !== "paga" ? "pagar" : "desfazer"} />
              <button className={p.comissaoStatus !== "paga" ? "btn" : "btn sec"}>{p.comissaoStatus !== "paga" ? "Marcar comissão como paga" : "Desfazer pagamento"}</button>
            </form>
          </div>
        </div>
      )}

      <h2>Histórico do pedido</h2>
      <div className="card">
        <ul className="rep-historico">{p.eventos.map((e) => <li key={e.id}><span className={`selo ${classeStatus(e.status)}`}>{nomeStatus(e.status)}</span> <span className="suave">{dataHora(e.criadoEm)} · {e.por}</span>{e.nota && <div>{e.nota}</div>}</li>)}</ul>
      </div>
    </>
  );
}
