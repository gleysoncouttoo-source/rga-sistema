// Emitir NF-e a partir do pedido do representante: cliente, produtos e impostos já preenchidos.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { exigir } from "@/lib/auth";
import { brl } from "@/lib/formato";
import { baseUrl } from "@/lib/baseUrl";
import BotaoEnviando from "@/components/BotaoEnviando";
import {
  FRETE, IND_IE, PAGAMENTO, UFS, buscarCnpj, emitirNota, infoPadrao, lerConfigNfe, ncmDosCodigos, nomeAmbiente, pagamentoDaCondicao,
  pendenciasConfig, soDigitos, validarNota, type DadosNota, type Destinatario, type ItemNota,
} from "@/lib/nfe";

export const dynamic = "force-dynamic";

const num = (v: FormDataEntryValue | null) => { const t = String(v ?? "").trim().replace(/[^\d,.-]/g, ""); if (!t) return null; const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return Number.isFinite(n) ? n : null; };
const txt = (f: FormData, k: string, max = 120) => String(f.get(k) ?? "").trim().slice(0, max);
const chaveRascunho = (pedidoId: number) => `nfeRascunho:${pedidoId}`;
const volta = (numero: number, q: Record<string, string>) => redirect(`/representantes/pedidos/${numero}/nfe?${new URLSearchParams(q)}`);

type Rascunho = { itens: (Pick<ItemNota, "codigo" | "descricao" | "ncm" | "cfop" | "quantidade" | "preco">)[]; frete: { modalidade: number; valor: number }; pagamento: string; info: string; volumes: DadosNota["volumes"] };

/** Lê o formulário, guarda o cliente e os NCM (para a próxima nota) e devolve os dados da nota. */
async function lerFormulario(form: FormData) {
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: Number(form.get("id")) }, include: { itens: true } });
  const c = await lerConfigNfe();
  const dest: Destinatario = {
    nome: txt(form, "nome", 160), documento: soDigitos(txt(form, "documento")), ie: txt(form, "ie", 20), indicadorIe: [1, 2, 9].includes(Number(form.get("indicadorIe"))) ? Number(form.get("indicadorIe")) : 1,
    cep: soDigitos(txt(form, "cep")), logradouro: txt(form, "logradouro"), numero: txt(form, "numeroEnd", 20), complemento: txt(form, "complemento"), bairro: txt(form, "bairro"),
    cidade: txt(form, "cidade"), uf: txt(form, "uf", 2).toUpperCase(), telefone: soDigitos(txt(form, "telefone")), email: txt(form, "email").toLowerCase(),
  };
  // cliente do pedido: cria se não tiver, e guarda os dados da nota nele
  const dadosCli = { nome: dest.nome || p.clienteNome, documento: dest.documento, ie: dest.ie, indicadorIe: dest.indicadorIe, cep: dest.cep, logradouro: dest.logradouro, numeroEnd: dest.numero, complemento: dest.complemento, bairro: dest.bairro, cidade: dest.cidade, uf: dest.uf, telefone: dest.telefone, email: dest.email };
  if (p.clienteId) await db.repCliente.update({ where: { id: p.clienteId }, data: dadosCli });
  else { const cli = await db.repCliente.create({ data: { representanteId: p.representanteId, contato: p.clienteContato, ...dadosCli } }); await db.repPedido.update({ where: { id: p.id }, data: { clienteId: cli.id } }); }
  const itens: ItemNota[] = [];
  const linhas = Math.min(Number(form.get("linhas")) || 0, 300);
  const todas: Rascunho["itens"] = [];
  for (let k = 0; k < linhas; k++) {
    const q = num(form.get(`q_${k}`)) ?? 0;
    const cfop = soDigitos(txt(form, `cfop_${k}`, 4));
    const codigo = txt(form, `cod_${k}`, 60);
    const ncm = soDigitos(txt(form, `ncm_${k}`, 10));
    const descricao = txt(form, `d_${k}`, 120), preco = num(form.get(`p_${k}`)) ?? 0;
    todas.push({ codigo, descricao, ncm, cfop, quantidade: q, preco });
    if (codigo && ncm.length === 8) await db.fiscalProduto.upsert({ where: { codigo: codigo.toUpperCase() }, update: { ncm }, create: { codigo: codigo.toUpperCase(), ncm } });
    if (q <= 0) continue;
    itens.push({ codigo, descricao, ncm, cest: "", cfop: cfop || (dest.uf && dest.uf === c.nfeUf ? c.nfeCfopDentro : c.nfeCfopFora), origem: 0, unidade: "UN", quantidade: q, preco });
  }
  const modalidade = [0, 1, 2, 9].includes(Number(form.get("frete"))) ? Number(form.get("frete")) : 9;
  const volQ = Math.round(num(form.get("volQtd")) ?? 0);
  const dados: DadosNota = {
    dest, itens, frete: { modalidade, valor: num(form.get("valorFrete")) ?? 0 }, pagamento: PAGAMENTO.some((x) => x[0] === form.get("pagamento")) ? String(form.get("pagamento")) : "15",
    info: String(form.get("info") ?? "").slice(0, 2000),
    volumes: volQ > 0 ? { quantidade: volQ, especie: txt(form, "volEspecie", 30) || "Caixa", pesoBruto: num(form.get("volBruto")), pesoLiquido: num(form.get("volLiquido")) } : null,
  };
  const rasc: Rascunho = { itens: todas, frete: dados.frete, pagamento: dados.pagamento, info: dados.info, volumes: dados.volumes };
  await db.configuracao.upsert({ where: { chave: chaveRascunho(p.id) }, update: { valor: JSON.stringify(rasc) }, create: { chave: chaveRascunho(p.id), valor: JSON.stringify(rasc) } });
  return { p, c, dados };
}

async function acaoBuscarCnpj(form: FormData) {
  "use server";
  await exigir("representantes", "aprovar");
  const { p, dados } = await lerFormulario(form);
  const r = await buscarCnpj(dados.dest.documento);
  if ("erro" in r) volta(p.numero, { erro: r.erro });
  const d = r as Exclude<typeof r, { erro: string }>;
  const cli = await db.repPedido.findUniqueOrThrow({ where: { id: p.id }, select: { clienteId: true } });
  // o que veio da Receita preenche; o que já estava digitado e a Receita não tem continua
  await db.repCliente.update({ where: { id: cli.clienteId! }, data: {
    nome: d.nome || dados.dest.nome, logradouro: d.logradouro || dados.dest.logradouro, numeroEnd: d.numero || dados.dest.numero, complemento: d.complemento || dados.dest.complemento,
    bairro: d.bairro || dados.dest.bairro, cidade: d.cidade || dados.dest.cidade, uf: d.uf || dados.dest.uf, cep: d.cep || dados.dest.cep,
    telefone: dados.dest.telefone || d.telefone, email: dados.dest.email || d.email,
  } });
  volta(p.numero, { msg: "Dados do CNPJ preenchidos pela Receita. Confira a inscrição estadual (a Receita não informa) e emita." });
}

async function acaoEmitir(form: FormData) {
  "use server";
  const u = await exigir("representantes", "aprovar");
  const { p, c, dados } = await lerFormulario(form);
  const erros = validarNota(dados, c);
  if (erros.length) volta(p.numero, { erro: erros.join("\n") });
  const r = await emitirNota(p.id, dados, u.nome, await baseUrl());
  if ("erro" in r) volta(p.numero, { erro: r.erro! });
  const n = await db.notaFiscal.findUniqueOrThrow({ where: { id: r.notaId! } });
  if (n.status === "erro") volta(p.numero, { erro: `A SEFAZ recusou a nota: ${n.mensagem ?? ""}`.trim() });
  await db.configuracao.deleteMany({ where: { chave: chaveRascunho(p.id) } });
  const teste = n.ambiente !== "producao";
  const msg = n.status === "autorizado"
    ? teste ? `Nota de TESTE nº ${n.numero} autorizada (sem valor fiscal). O pedido e a comissão não mudam em teste.` : `NF-e nº ${n.numero} autorizada. O pedido foi para Faturado, a nota já está na Área do representante e a comissão passou a ser sobre o valor da nota.`
    : "Nota enviada. A SEFAZ ainda está processando: clique em Conferir na seção NF-e daqui a alguns segundos.";
  redirect(`/representantes/pedidos/${p.numero}?msg=${encodeURIComponent(msg)}#nfe`);
}

async function acaoRecomecar(form: FormData) {
  "use server";
  await exigir("representantes", "aprovar");
  const p = await db.repPedido.findUniqueOrThrow({ where: { id: Number(form.get("id")) } });
  await db.configuracao.deleteMany({ where: { chave: chaveRascunho(p.id) } });
  volta(p.numero, { msg: "Produtos, frete e observações voltaram a ser os do pedido." });
}

export default async function EmitirNfe({ params, searchParams }: { params: Promise<{ numero: string }>; searchParams: Promise<{ msg?: string; erro?: string }> }) {
  await exigir("representantes", "aprovar");
  const { numero } = await params;
  const sp = await searchParams;
  const p = await db.repPedido.findUnique({ where: { numero: Number(numero) || 0 }, include: { itens: { orderBy: { id: "asc" } }, cliente: true, representante: true } });
  if (!p) notFound();
  const c = await lerConfigNfe();
  const pend = pendenciasConfig(c);
  const rascRow = await db.configuracao.findUnique({ where: { chave: chaveRascunho(p.id) } });
  let rasc: Rascunho | null = null;
  try { rasc = rascRow ? (JSON.parse(rascRow.valor) as Rascunho) : null; } catch { rasc = null; }
  const ncms = await ncmDosCodigos(p.itens.map((i) => ({ codigo: i.codigo, produtoId: i.produtoId })), c);
  const linhas = rasc?.itens.length ? rasc.itens.map((i) => ({ ...i, lembrado: true }))
    : p.itens.map((i, k) => ({ codigo: i.codigo, descricao: [i.produtoNome, i.variacao].filter(Boolean).join(" · "), ncm: ncms[k].ncm, cfop: "", quantidade: i.quantidade, preco: i.precoUnit ?? 0, lembrado: ncms[k].lembrado }));
  const cli = p.cliente;
  const doc = cli?.documento || p.clienteDocumento;
  const produtos = linhas.reduce((s, l) => s + l.quantidade * l.preco, 0);
  const ufDest = cli?.uf || "";
  const ja = await db.notaFiscal.findMany({ where: { pedidoId: p.id, status: { in: ["autorizado", "processando"] }, ambiente: "producao" }, select: { numero: true, status: true } });
  return (
    <>
      <div className="topo">
        <h1 style={{ margin: 0 }}>Emitir NF-e · pedido #{p.numero}</h1>
        <div className="acoes"><Link className="btn sec peq" href={`/representantes/pedidos/${p.numero}`}>Voltar ao pedido</Link></div>
      </div>
      <div className={`aviso ${c.nfeAmbiente === "producao" ? "ok" : "alerta"}`}>
        Ambiente: <b>{nomeAmbiente(c.nfeAmbiente)}</b>. {c.nfeAmbiente === "producao" ? "A nota vale de verdade e vai para a SEFAZ." : "Notas de teste não têm valor fiscal e não mudam o pedido nem a comissão."} <Link href="/representantes/notas#configurar">Mudar</Link>
      </div>
      {pend.length > 0 && <div className="aviso erro">Antes de emitir, falta configurar: {pend.join(", ")}. <Link href="/representantes/notas#configurar">Configurar emissão</Link></div>}
      {ja.length > 0 && <div className="aviso alerta">Este pedido já tem NF-e {ja.map((n) => n.numero || "em processamento").join(", ")}. Para emitir outra, cancele a anterior no pedido.</div>}
      {sp.msg && <div className="aviso ok">{sp.msg}</div>}
      {sp.erro && <div className="aviso erro" style={{ whiteSpace: "pre-line" }}>{sp.erro}</div>}

      <form action={acaoEmitir}>
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="linhas" value={linhas.length} />
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Cliente (destinatário)</h2>
          <div className="campos">
            <label>CNPJ ou CPF<input name="documento" defaultValue={doc} inputMode="numeric" required /></label>
            <div className="acoes" style={{ alignSelf: "end" }}><button className="btn sec" formAction={acaoBuscarCnpj} formNoValidate>Buscar dados pelo CNPJ</button></div>
            <label className="inteiro">Razão social / nome<input name="nome" defaultValue={cli?.nome || p.clienteNome} required /></label>
            <label>Inscrição estadual
              <select name="indicadorIe" defaultValue={String(cli?.indicadorIe ?? 1)}>{IND_IE.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            </label>
            <label>Número da inscrição estadual<input name="ie" defaultValue={cli?.ie ?? ""} inputMode="numeric" placeholder="Só se for contribuinte" /></label>
            <label>CEP<input name="cep" defaultValue={cli?.cep ?? ""} inputMode="numeric" /></label>
            <label className="inteiro">Rua / avenida<input name="logradouro" defaultValue={cli?.logradouro ?? ""} /></label>
            <label>Número<input name="numeroEnd" defaultValue={cli?.numeroEnd ?? ""} /></label>
            <label>Complemento<input name="complemento" defaultValue={cli?.complemento ?? ""} /></label>
            <label>Bairro<input name="bairro" defaultValue={cli?.bairro ?? ""} /></label>
            <label>Cidade<input name="cidade" defaultValue={cli?.cidade || p.clienteCidade.split("/")[0]?.trim() || ""} /></label>
            <label>Estado (UF)<select name="uf" defaultValue={ufDest}><option value="">Escolha…</option>{UFS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
            <label>Telefone<input name="telefone" defaultValue={cli?.telefone || soDigitos(p.clienteContato)} inputMode="tel" /></label>
            <label>E-mail (recebe a nota)<input name="email" type="email" defaultValue={cli?.email ?? ""} /></label>
          </div>
          <p className="suave" style={{ marginBottom: 0 }}>Os dados ficam guardados no cadastro do cliente para as próximas notas.</p>
        </div>

        <div className="card tabela">
          <h2 style={{ marginTop: 0 }}>Produtos</h2>
          <table>
            <thead><tr><th>Produto</th><th>NCM</th><th>CFOP</th><th className="n">Qtd.</th><th className="n">Preço</th><th className="n">Total</th></tr></thead>
            <tbody>{linhas.map((l, k) => (
              <tr key={k}>
                <td><input type="hidden" name={`cod_${k}`} value={l.codigo} /><input name={`d_${k}`} defaultValue={l.descricao} style={{ minWidth: 220 }} aria-label="Descrição" /><div className="suave">{l.codigo || "sem código"}</div></td>
                <td><input name={`ncm_${k}`} defaultValue={l.ncm} inputMode="numeric" maxLength={10} style={{ width: 110 }} aria-label="NCM" />{!l.lembrado && l.ncm && <div className="suave">padrão</div>}</td>
                <td><input name={`cfop_${k}`} defaultValue={l.cfop} inputMode="numeric" maxLength={4} placeholder="auto" style={{ width: 70 }} aria-label="CFOP" /></td>
                <td className="n"><input name={`q_${k}`} defaultValue={l.quantidade} inputMode="numeric" style={{ width: 80, textAlign: "right" }} aria-label="Quantidade" /></td>
                <td className="n"><input name={`p_${k}`} defaultValue={l.preco.toFixed(2).replace(".", ",")} inputMode="decimal" style={{ width: 95, textAlign: "right" }} aria-label="Preço" /></td>
                <td className="n">{brl(l.quantidade * l.preco)}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><td colSpan={5}><b>Total dos produtos</b> <span className="suave">(pedido: {brl(p.total)})</span></td><td className="n"><b>{brl(produtos)}</b></td></tr></tfoot>
          </table>
          {rasc && <div className="acoes" style={{ marginTop: 8 }}><button className="btn sec peq" formAction={acaoRecomecar} formNoValidate>Recomeçar com os itens do pedido</button></div>}
          <p className="suave" style={{ marginBottom: 0 }}>CFOP em branco = automático ({c.nfeCfopDentro} para {c.nfeUf || "o mesmo estado"}, {c.nfeCfopFora} para fora). Quantidade 0 tira o item da nota (nota parcial). O NCM digitado fica lembrado para o código.</p>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Frete, pagamento e observações</h2>
          <div className="campos">
            <label>Frete<select name="frete" defaultValue={String(rasc?.frete.modalidade ?? c.nfeFrete)}>{FRETE.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Valor do frete na nota<input name="valorFrete" defaultValue={rasc?.frete.valor ? String(rasc.frete.valor).replace(".", ",") : ""} inputMode="decimal" placeholder="0,00" /></label>
            <label>Forma de pagamento<select name="pagamento" defaultValue={rasc?.pagamento ?? pagamentoDaCondicao(p.condicao)}>{PAGAMENTO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Volumes (caixas)<input name="volQtd" defaultValue={rasc?.volumes?.quantidade ?? ""} inputMode="numeric" placeholder="opcional" /></label>
            <label>Espécie<input name="volEspecie" defaultValue={rasc?.volumes?.especie ?? "Caixa"} /></label>
            <label>Peso bruto (kg)<input name="volBruto" defaultValue={rasc?.volumes?.pesoBruto ?? ""} inputMode="decimal" placeholder="opcional" /></label>
            <label>Peso líquido (kg)<input name="volLiquido" defaultValue={rasc?.volumes?.pesoLiquido ?? ""} inputMode="decimal" placeholder="opcional" /></label>
            <label className="inteiro">Informações complementares (saem na nota)<textarea name="info" rows={3} defaultValue={rasc?.info ?? infoPadrao(c, { numero: p.numero, representante: p.representante.nome }, produtos)} /></label>
          </div>
        </div>

        <div className="acoes" style={{ marginBottom: 24 }}>
          <BotaoEnviando className="btn destaque" enviando="Enviando para a SEFAZ…">{c.nfeAmbiente === "producao" ? "Emitir NF-e" : "Emitir nota de teste"}</BotaoEnviando>
          <span className="suave">{c.nfeAmbiente === "producao" ? `Autorizada, a nota vai para ${p.representante.nome} na Área do representante e a comissão passa a ser sobre o valor dela.` : "Em teste, nada muda no pedido."}</span>
        </div>
      </form>
    </>
  );
}
