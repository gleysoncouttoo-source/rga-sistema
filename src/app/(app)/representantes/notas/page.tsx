// Notas fiscais (NF-e) emitidas pelo sistema + configuração da emissão (emissora Focus NFe).
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { PERIODOS, periodo } from "@/lib/rep";
import { brl, dataHora } from "@/lib/formato";
import { baseUrl } from "@/lib/baseUrl";
import BotaoEnviando from "@/components/BotaoEnviando";
import {
  CSOSN, FRETE, PADRAO, PIS_COFINS, STATUS_NFE, UFS, buscarCnpj, classeNfe, conferirNota, hostDo, lerConfigNfe, nomeAmbiente, pendenciasConfig,
  salvarConfigNfe, soDigitos, tokenDo, type Ambiente, type ConfigNfe,
} from "@/lib/nfe";

export const dynamic = "force-dynamic";

const volta = (q: Record<string, string>, ancora = "") => redirect(`/representantes/notas?${new URLSearchParams(q)}${ancora}`);
const t = (f: FormData, k: string, max = 300) => String(f.get(k) ?? "").trim().slice(0, max);

async function acaoConfig(form: FormData) {
  "use server";
  const u = await exigir("representantes", "aprovar");
  const atual = await lerConfigNfe();
  const amb = t(form, "nfeAmbiente") === "producao" ? "producao" : "homologacao";
  const d: Partial<ConfigNfe> = {
    nfeAmbiente: amb, nfeCnpj: soDigitos(t(form, "nfeCnpj")), nfeUf: UFS.includes(t(form, "nfeUf")) ? t(form, "nfeUf") : "",
    nfeNatureza: t(form, "nfeNatureza", 60) || PADRAO.nfeNatureza, nfeCfopDentro: soDigitos(t(form, "nfeCfopDentro")).slice(0, 4) || PADRAO.nfeCfopDentro,
    nfeCfopFora: soDigitos(t(form, "nfeCfopFora")).slice(0, 4) || PADRAO.nfeCfopFora, nfeCsosn: CSOSN.some((c) => c[0] === t(form, "nfeCsosn")) ? t(form, "nfeCsosn") : "102",
    nfeCreditoPct: t(form, "nfeCreditoPct", 8), nfePisCofins: PIS_COFINS.some((c) => c[0] === t(form, "nfePisCofins")) ? t(form, "nfePisCofins") : "49",
    nfeNcmFechaduras: soDigitos(t(form, "nfeNcmFechaduras")).slice(0, 8), nfeNcmMacanetas: soDigitos(t(form, "nfeNcmMacanetas")).slice(0, 8), nfeNcmAcessorios: soDigitos(t(form, "nfeNcmAcessorios")).slice(0, 8),
    nfeInfo: t(form, "nfeInfo", 1000), nfeFrete: FRETE.some((c) => c[0] === t(form, "nfeFrete")) ? t(form, "nfeFrete") : "1",
  };
  // senhas: em branco = continua a que estava; "apagar" apaga
  for (const k of ["nfeTokenHomologacao", "nfeTokenProducao"] as const) {
    const v = t(form, k, 200);
    if (v.toLowerCase() === "apagar") d[k] = ""; else if (v) d[k] = v;
  }
  let extra = "";
  if (!d.nfeUf && d.nfeCnpj?.length === 14) {
    const r = await buscarCnpj(d.nfeCnpj);
    if (!("erro" in r) && r.uf) { d.nfeUf = r.uf; extra = ` Estado ${r.uf} preenchido pelo CNPJ.`; }
  }
  await salvarConfigNfe(d);
  await auditar(u.nome, "alterou configuração da NF-e", `${nomeAmbiente(amb)}${atual.nfeAmbiente !== amb ? " (ambiente trocado)" : ""}`);
  volta({ msg: "Configuração salva." + extra }, "#configurar");
}

async function acaoTestar(form: FormData) {
  "use server";
  await exigir("representantes", "aprovar");
  const c = await lerConfigNfe();
  const amb = (form.get("amb") === "producao" ? "producao" : "homologacao") as Ambiente;
  const token = tokenDo(c, amb);
  if (!token) volta({ erro: `Falta a senha (token) de ${amb === "producao" ? "produção" : "teste"}.` }, "#configurar");
  let http = 0;
  try {
    const r = await fetch(`${hostDo(amb)}/v2/nfe/rga-teste-de-ligacao`, { cache: "no-store", signal: AbortSignal.timeout(15000), headers: { Authorization: "Basic " + Buffer.from(`${token}:`).toString("base64") } });
    http = r.status;
  } catch { http = 0; }
  if (http === 404 || http === 200) volta({ msg: `Ligação com a Focus NFe (${amb === "producao" ? "produção" : "teste"}) OK: a senha foi aceita.` }, "#configurar");
  volta({ erro: http === 401 || http === 403 ? "A Focus NFe recusou a senha (token). Copie de novo no painel da Focus (Minha conta → Tokens)." : `A Focus NFe não respondeu como esperado (código ${http || "sem resposta"}).` }, "#configurar");
}

async function acaoConferirTodas() {
  "use server";
  const u = await exigir("representantes", "editar");
  const ps = await db.notaFiscal.findMany({ where: { status: "processando" }, select: { id: true }, take: 20 });
  const base = await baseUrl();
  for (const n of ps) await conferirNota(n.id, u.nome, base);
  volta({ msg: ps.length ? `${ps.length} nota(s) conferida(s) na SEFAZ.` : "Nenhuma nota esperando a SEFAZ." });
}

export default async function NotasFiscais({ searchParams }: { searchParams: Promise<{ status?: string; amb?: string; per?: string; q?: string; msg?: string; erro?: string }> }) {
  const u = await exigir("representantes");
  const aprova = pode(u.permissoes, "representantes", "aprovar");
  const sp = await searchParams;
  const per = periodo(sp.per, "mes");
  const amb = sp.amb === "homologacao" ? "homologacao" : sp.amb === "todos" ? undefined : "producao";
  const q = (sp.q ?? "").trim();
  const where = {
    ...(amb ? { ambiente: amb } : {}),
    ...(sp.status ? { status: sp.status } : {}),
    ...(per.de || per.ate ? { criadoEm: { ...(per.de ? { gte: per.de } : {}), ...(per.ate ? { lt: per.ate } : {}) } } : {}),
    ...(q ? { OR: [{ destinatario: { contains: q, mode: "insensitive" as const } }, { numero: q }, ...(/^\d+$/.test(q) ? [{ pedido: { numero: Number(q) } }, { documento: { contains: q } }] : [])] } : {}),
  };
  const [notas, c] = await Promise.all([
    db.notaFiscal.findMany({ where, include: { pedido: { select: { numero: true, representante: { select: { nome: true } } } } }, orderBy: { id: "desc" }, take: 300 }),
    lerConfigNfe(),
  ]);
  const autorizadas = notas.filter((n) => n.status === "autorizado");
  const pend = pendenciasConfig(c);
  const temH = !!tokenDo(c, "homologacao"), temP = !!tokenDo(c, "producao");
  const esperando = notas.filter((n) => n.status === "processando").length;
  return (
    <>
      <h1>Notas fiscais</h1>
      {sp.msg && <div className="aviso ok">{sp.msg}</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <div className={`aviso ${c.nfeAmbiente === "producao" ? "ok" : "alerta"}`}>
        Emitindo em: <b>{nomeAmbiente(c.nfeAmbiente)}</b>.{pend.length ? ` Falta configurar: ${pend.join(", ")}.` : ""} Para emitir, abra o pedido em <Link href="/representantes">Pedidos</Link> e clique em <b>Emitir NF-e</b>.
      </div>
      <div className="grade">
        <div className="kpi"><div className="r">Autorizadas ({per.nome.toLowerCase()})</div><div className="v">{autorizadas.length}</div></div>
        <div className="kpi"><div className="r">Valor das notas</div><div className="v">{brl(autorizadas.reduce((s, n) => s + n.valorTotal, 0))}</div></div>
        <div className="kpi"><div className="r">Com erro</div><div className="v">{notas.filter((n) => n.status === "erro").length}</div></div>
        <div className="kpi"><div className="r">Esperando a SEFAZ</div><div className="v">{esperando}</div>{esperando > 0 && <form action={acaoConferirTodas}><BotaoEnviando className="btn peq" enviando="Conferindo…">Conferir agora</BotaoEnviando></form>}</div>
      </div>
      <form className="linha-form card" style={{ padding: 12 }}>
        <label>Ambiente<select name="amb" defaultValue={sp.amb ?? "producao"}><option value="producao">Produção (valem)</option><option value="homologacao">Teste</option><option value="todos">Todos</option></select></label>
        <label>Situação<select name="status" defaultValue={sp.status ?? ""}><option value="">Todas</option>{Object.entries(STATUS_NFE).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Período<select name="per" defaultValue={per.k}>{PERIODOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Buscar<input name="q" defaultValue={q} placeholder="Cliente, nº da nota ou do pedido" /></label>
        <button className="btn sec">Filtrar</button>
      </form>
      <div className="card tabela">
        {!notas.length ? <p className="suave" style={{ margin: 0 }}>Nenhuma nota neste filtro.</p> : (
          <table>
            <thead><tr><th>Emitida</th><th>Nota</th><th>Pedido</th><th>Cliente</th><th className="n">Valor</th><th>Situação</th><th></th></tr></thead>
            <tbody>{notas.map((n) => (
              <tr key={n.id}>
                <td>{dataHora(n.criadoEm)}</td>
                <td>{n.numero ? <b>{n.numero}</b> : "—"}{n.ambiente !== "producao" && <span className="selo alerta" style={{ marginLeft: 6 }}>TESTE</span>}</td>
                <td>{n.pedido ? <Link href={`/representantes/pedidos/${n.pedido.numero}#nfe`}>#{n.pedido.numero}</Link> : "—"}<div className="suave">{n.pedido?.representante.nome}</div></td>
                <td>{n.destinatario}<div className="suave">{n.documento}</div></td>
                <td className="n">{brl(n.valorTotal)}</td>
                <td><span className={`selo ${classeNfe(n.status)}`}>{STATUS_NFE[n.status]}</span>{n.status === "erro" && n.mensagem && <div className="erro-txt">{n.mensagem.slice(0, 160)}</div>}</td>
                <td>{n.status === "autorizado" && <a className="btn sec peq" href={`/representantes/notas/arquivo/${n.id}/pdf`} target="_blank" rel="noreferrer">DANFE</a>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {aprova && (
        <div className="card" id="configurar">
          <h2 style={{ marginTop: 0 }}>Configurar emissão</h2>
          <p className="suave" style={{ marginTop: 0 }}>A nota é emitida pela <b>Focus NFe</b>. O certificado digital A1, a inscrição estadual, o endereço da R.G.A e a numeração (série e próximo número) ficam cadastrados no painel da Focus. Aqui ficam a senha de acesso (token) e as regras dos impostos. Confirme os impostos com o contador antes de passar para produção.</p>
          <form action={acaoConfig} className="campos">
            <label>Ambiente de emissão<select name="nfeAmbiente" defaultValue={c.nfeAmbiente}><option value="homologacao">Teste (homologação, sem valor)</option><option value="producao">Produção (vale de verdade)</option></select></label>
            <label>Token de teste (homologação) {temH && <span className="token-ok">· salvo</span>}<input name="nfeTokenHomologacao" type="password" autoComplete="off" placeholder={temH ? "Em branco mantém o salvo" : "Cole o token de homologação"} /></label>
            <label>Token de produção {temP && <span className="token-ok">· salvo</span>}<input name="nfeTokenProducao" type="password" autoComplete="off" placeholder={temP ? "Em branco mantém o salvo" : "Cole o token de produção"} /></label>
            <label>CNPJ da R.G.A<input name="nfeCnpj" defaultValue={c.nfeCnpj} inputMode="numeric" /></label>
            <label>Estado (UF) da R.G.A<select name="nfeUf" defaultValue={c.nfeUf}><option value="">Pegar pelo CNPJ</option>{UFS.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
            <label>Natureza da operação<input name="nfeNatureza" defaultValue={c.nfeNatureza} maxLength={60} /></label>
            <label>CFOP no mesmo estado<input name="nfeCfopDentro" defaultValue={c.nfeCfopDentro} inputMode="numeric" maxLength={4} /></label>
            <label>CFOP para outro estado<input name="nfeCfopFora" defaultValue={c.nfeCfopFora} inputMode="numeric" maxLength={4} /></label>
            <label className="inteiro">ICMS (CSOSN do Simples Nacional)<select name="nfeCsosn" defaultValue={c.nfeCsosn}>{CSOSN.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Alíquota do crédito de ICMS % <span className="suave">(só CSOSN 101)</span><input name="nfeCreditoPct" defaultValue={c.nfeCreditoPct} inputMode="decimal" placeholder="Ex.: 1,25" /></label>
            <label>PIS e COFINS (CST)<select name="nfePisCofins" defaultValue={c.nfePisCofins}>{PIS_COFINS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Frete padrão<select name="nfeFrete" defaultValue={c.nfeFrete}>{FRETE.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>NCM padrão das fechaduras<input name="nfeNcmFechaduras" defaultValue={c.nfeNcmFechaduras} inputMode="numeric" maxLength={8} /></label>
            <label>NCM padrão das maçanetas<input name="nfeNcmMacanetas" defaultValue={c.nfeNcmMacanetas} inputMode="numeric" maxLength={8} /></label>
            <label>NCM padrão dos acessórios<input name="nfeNcmAcessorios" defaultValue={c.nfeNcmAcessorios} inputMode="numeric" maxLength={8} placeholder="Preencher na nota" /></label>
            <label className="inteiro">Texto que sai em toda nota (informações complementares)<textarea name="nfeInfo" rows={2} defaultValue={c.nfeInfo} /></label>
            <p className="suave inteiro" style={{ margin: 0 }}>Para apagar um token salvo, escreva <b>apagar</b> no campo. O NCM de cada produto fica lembrado depois da primeira nota e pode ser trocado na tela de emissão.</p>
            <div className="acoes inteiro"><button className="btn destaque">Salvar configuração</button></div>
          </form>
          <div className="acoes" style={{ marginTop: 12 }}>
            <form action={acaoTestar}><input type="hidden" name="amb" value="homologacao" /><BotaoEnviando className="btn sec peq" enviando="Testando…">Testar ligação (teste)</BotaoEnviando></form>
            <form action={acaoTestar}><input type="hidden" name="amb" value="producao" /><BotaoEnviando className="btn sec peq" enviando="Testando…">Testar ligação (produção)</BotaoEnviando></form>
          </div>
        </div>
      )}
    </>
  );
}
