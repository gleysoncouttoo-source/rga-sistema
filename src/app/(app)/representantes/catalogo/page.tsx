import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { CATEGORIAS, USOS, catalogoCompleto, lerAjustes, salvarAjuste } from "@/lib/rep";
import { buscarDoSite, importarDoSite } from "@/lib/repImportar";
import { dataHora } from "@/lib/formato";
import FotoInput from "@/components/FotoInput";
import BotaoEnviando from "@/components/BotaoEnviando";
import Excluir from "@/components/Excluir";

const preco = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim().replace(/\./g, "").replace(",", "."); if (!s) return null; const n = Number(s); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
const volta = (msg: string, erro = false) => redirect(`/representantes/catalogo?${erro ? "erro" : "msg"}=${encodeURIComponent(msg)}`);

async function salvarTudo(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const cat = await catalogoCompleto();
  const itens = new Map((await db.item.findMany({ where: { tipo: "produto", codigo: { not: null } }, select: { id: true, codigo: true, precoRepAvista: true, precoRepCartao: true, precoRepParcelado: true } })).map((i) => [i.codigo!.toUpperCase(), i]));
  const atuais = new Map((await db.repPreco.findMany()).map((p) => [p.chave, p]));
  let mud = 0; const erros: string[] = [];
  const vistas = new Set<string>();
  for (const p of cat) {
    if (form.has(`pv_${p.id}`)) {
      const oculto = !form.get(`vis_${p.id}`);
      const base = await db.repProduto.findUnique({ where: { id: p.id }, select: { oculto: true } });
      if (base && base.oculto !== oculto) { await db.repProduto.update({ where: { id: p.id }, data: { oculto } }); mud++; }
    }
    for (const l of p.linhas) {
      if (vistas.has(l.chave) || !form.has(`av_${l.chave}`)) continue;
      vistas.add(l.chave);
      const av = preco(form.get(`av_${l.chave}`)), ca = preco(form.get(`ca_${l.chave}`)), pa = preco(form.get(`pa_${l.chave}`));
      const n = [av, ca, pa].filter((x) => x != null).length;
      if (n !== 0 && n !== 3) { erros.push(`${l.codigo || p.nome}: preencha os 3 preços ou deixe os 3 em branco`); continue; }
      const it = l.codigo ? itens.get(l.codigo.toUpperCase()) : undefined;
      if (it) {
        if (it.precoRepAvista !== av || it.precoRepCartao !== ca || it.precoRepParcelado !== pa) { await db.item.update({ where: { id: it.id }, data: { precoRepAvista: av, precoRepCartao: ca, precoRepParcelado: pa } }); mud++; }
      }
      const min = String(form.get(`mi_${l.chave}`) ?? "").trim();
      const dados = {
        ...(it ? {} : { avista: av, cartao: ca, parcelado: pa }),
        prazo: String(form.get(`pz_${l.chave}`) ?? "").trim().slice(0, 120) || null,
        minimo: /^\d+$/.test(min) && Number(min) > 0 ? Number(min) : null,
        sku: String(form.get(`sk_${l.chave}`) ?? "").trim().slice(0, 80) || null,
      };
      const a = atuais.get(l.chave);
      const igual = a && (["prazo", "minimo", "sku", ...(it ? [] : ["avista", "cartao", "parcelado"])] as const).every((k) => (a as Record<string, unknown>)[k] === (dados as Record<string, unknown>)[k]);
      if (!a && Object.values(dados).every((v) => v == null)) continue;
      if (!igual) { await db.repPreco.upsert({ where: { chave: l.chave }, update: dados, create: { chave: l.chave, ...dados } }); mud++; }
    }
  }
  if (mud) await auditar(u.nome, "alterou catálogo dos representantes", `${mud} alteração(ões)`);
  revalidatePath("/representantes/catalogo");
  volta(erros.length ? `Salvo, menos: ${erros.slice(0, 5).join("; ")}.` : mud ? `Salvo (${mud} alteração(ões)).` : "Nada mudou.", erros.length > 0);
}

async function novoProduto(form: FormData) {
  "use server";
  const u = await exigir("representantes", "criar");
  const nome = String(form.get("nome") || "").trim().slice(0, 200);
  if (nome.length < 3) volta("Informe o nome do produto.", true);
  const codigo = String(form.get("codigo") || "").trim().slice(0, 40) || null;
  const id = "px-" + randomBytes(4).toString("hex");
  const foto = String(form.get("foto") || "");
  const ult = await db.repProduto.aggregate({ _max: { ordem: true } });
  await db.repProduto.create({ data: { id, nome, categoria: CATEGORIAS[String(form.get("categoria"))] ? String(form.get("categoria")) : "acessorios", uso: USOS[String(form.get("uso"))] ? String(form.get("uso")) : null, codigo, descricao: String(form.get("descricao") || "").trim() || null, fotos: JSON.stringify(foto.startsWith("data:image") ? [foto] : []), origem: "sistema", ordem: (ult._max.ordem ?? 0) + 1 } });
  const av = preco(form.get("av")), ca = preco(form.get("ca")), pa = preco(form.get("pa"));
  const chave = codigo || `${id}|`;
  await db.repPreco.upsert({ where: { chave }, update: { avista: av, cartao: ca, parcelado: pa }, create: { chave, avista: av, cartao: ca, parcelado: pa } });
  await auditar(u.nome, "criou produto no catálogo dos representantes", nome);
  volta(`Produto "${nome}" adicionado.`);
}

async function excluirProduto(form: FormData) {
  "use server";
  const u = await exigir("representantes", "excluir");
  const id = String(form.get("id"));
  const p = await db.repProduto.findUnique({ where: { id } });
  if (!p || p.origem !== "sistema") volta("Só dá para excluir produto adicionado aqui. Os do site você esconde.", true);
  await db.repProduto.delete({ where: { id } });
  await auditar(u.nome, "excluiu produto do catálogo dos representantes", p!.nome);
  volta("Produto excluído.");
}

async function salvarAjustes(form: FormData) {
  "use server";
  const u = await exigir("representantes", "editar");
  const c = String(form.get("comissao") || "").replace(",", ".").trim(), m = String(form.get("minimo") || "").trim();
  if (c && Number.isFinite(Number(c))) await salvarAjuste("repComissaoPadrao", String(Number(c)));
  if (/^\d+$/.test(m)) await salvarAjuste("repMinimoTotal", m);
  await salvarAjuste("repWhatsapp", String(form.get("whatsapp") || "").replace(/\D/g, ""));
  await salvarAjuste("repCondicoes", String(form.get("condicoes") || "").slice(0, 20000));
  await auditar(u.nome, "alterou ajustes dos representantes");
  volta("Ajustes salvos. A comissão padrão vale para os próximos pedidos.");
}

async function material(form: FormData) {
  "use server";
  await exigir("representantes", "editar");
  const titulo = String(form.get("titulo") || "").trim().slice(0, 160);
  const url = String(form.get("url") || "").trim();
  const f = form.get("arquivo");
  if (f instanceof File && f.size > 0) {
    if (f.size > 4 * 1024 * 1024) volta("Arquivo grande demais (máximo 4 MB). Para arquivos maiores, use um link (Google Drive, por exemplo).", true);
    const b64 = Buffer.from(await f.arrayBuffer()).toString("base64");
    await db.repMaterial.create({ data: { titulo: titulo || f.name, nome: f.name, tamanho: f.size, arquivo: `data:${f.type || "application/octet-stream"};base64,${b64}` } });
  } else if (/^https?:\/\//.test(url)) {
    await db.repMaterial.create({ data: { titulo: titulo || url, url, nome: "link" } });
  } else volta("Escolha um arquivo ou cole um link.", true);
  volta("Material adicionado.");
}

async function excluirMaterial(form: FormData) {
  "use server";
  await exigir("representantes", "excluir");
  await db.repMaterial.delete({ where: { id: Number(form.get("id")) } });
  volta("Material excluído.");
}

async function importar() {
  "use server";
  const u = await exigir("representantes", "editar");
  try {
    const r = await importarDoSite(await buscarDoSite(), u.nome);
    volta(`Dados do site trazidos: ${r.representantes} contas (${r.novos} novas), ${r.pedidos} pedidos (${r.pedidosNovos} novos), ${r.clientes} clientes novos, ${r.produtos} produtos, ${r.precos} linhas de preço, ${r.materiais} materiais.${r.avisos.length ? " Atenção: " + r.avisos.slice(0, 5).join(" ") : ""}`);
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    volta(`Não consegui trazer os dados do site: ${(e as Error).message}`, true);
  }
}

const v2 = (n: number | null | undefined) => (n == null ? "" : n.toFixed(2).replace(".", ","));

export default async function CatalogoRep({ searchParams }: { searchParams: Promise<{ msg?: string; erro?: string; cat?: string; q?: string }> }) {
  const u = await exigir("representantes");
  const edita = pode(u.permissoes, "representantes", "editar");
  const sp = await searchParams;
  const [cat, aj, materiais, imp] = await Promise.all([catalogoCompleto(), lerAjustes(), db.repMaterial.findMany({ select: { id: true, titulo: true, nome: true, tamanho: true, url: true }, orderBy: { criadoEm: "desc" } }), db.configuracao.findUnique({ where: { chave: "repImportadoEm" } })]);
  const q = (sp.q ?? "").trim().toLowerCase();
  const lista = cat.filter((p) => (!sp.cat || p.categoria === sp.cat) && (!q || `${p.nome} ${p.codigo ?? ""} ${p.linhas.map((l) => l.codigo).join(" ")}`.toLowerCase().includes(q)));
  const semPreco = cat.filter((p) => !p.oculto && p.linhas.some((l) => !l.precos)).length;
  return (
    <>
      <h1>Catálogo e preços dos representantes</h1>
      {sp.msg && <div className="aviso ok">{sp.msg}</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}
      <p className="suave">É o que os representantes veem em <b>/rep</b>: os 3 preços (atacado à vista, cartão e parcelado), prazo, quantidade mínima e o que aparece. Nos produtos que existem no sistema (código igual), o preço é o mesmo de Vendas → Preços do site. {semPreco > 0 && <b>{semPreco} produto(s) visível(is) sem preço (aparecem como “sob consulta”).</b>}</p>
      <form className="linha-form" style={{ marginBottom: 12 }}>
        <label>Categoria<select name="cat" defaultValue={sp.cat ?? ""}><option value="">Todas</option>{Object.entries(CATEGORIAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Buscar<input name="q" defaultValue={sp.q ?? ""} placeholder="Nome ou código" /></label>
        <button className="btn sec">Filtrar</button>
      </form>
      <form action={salvarTudo}>
        <div className="card tabela rep-cat-adm">
          <table>
            <thead><tr><th>Mostrar</th><th>Produto</th><th className="n">Atacado à vista</th><th className="n">Cartão</th><th className="n">Parcelado</th><th>Prazo</th><th className="n">Mín.</th><th>SKU</th></tr></thead>
            <tbody>{lista.map((p) => p.linhas.map((l, i) => (
              <tr key={p.id + l.chave} className={p.oculto ? "rep-oculto" : ""}>
                <td data-l="Mostrar">{i === 0 && <><input type="hidden" name={`pv_${p.id}`} value="1" /><input type="checkbox" name={`vis_${p.id}`} defaultChecked={!p.oculto} disabled={!edita} aria-label={`Mostrar ${p.nome}`} /></>}</td>
                <td><div className="com-foto"><span className="mini">{(l.foto || p.fotos[0]) ? <img src={l.foto || p.fotos[0]} alt="" loading="lazy" /> : null}</span><span className="t">{p.nome}{l.variacao && ` · ${l.variacao}`}<small>{l.codigo || "sem código"}{l.doSistema ? " · preço do sistema" : ""}{p.origem === "sistema" ? " · adicionado aqui" : ""}</small></span></div></td>
                <td className="n" data-l="À vista"><input name={`av_${l.chave}`} defaultValue={v2(l.precos?.atacado_avista)} inputMode="decimal" disabled={!edita} /></td>
                <td className="n" data-l="Cartão"><input name={`ca_${l.chave}`} defaultValue={v2(l.precos?.cartao)} inputMode="decimal" disabled={!edita} /></td>
                <td className="n" data-l="Parcelado"><input name={`pa_${l.chave}`} defaultValue={v2(l.precos?.parcelado_atacado)} inputMode="decimal" disabled={!edita} /></td>
                <td data-l="Prazo"><input name={`pz_${l.chave}`} defaultValue={l.prazo} disabled={!edita} className="rep-pz" /></td>
                <td className="n" data-l="Mínimo"><input name={`mi_${l.chave}`} defaultValue={l.minimo ?? ""} inputMode="numeric" disabled={!edita} className="rep-mi" /></td>
                <td data-l="SKU"><input name={`sk_${l.chave}`} defaultValue={l.sku} disabled={!edita} className="rep-sk" /></td>
              </tr>
            )))}</tbody>
          </table>
        </div>
        {edita && <div className="acoes" style={{ position: "sticky", bottom: 8, zIndex: 2 }}><BotaoEnviando enviando="Salvando…" className="btn destaque">Salvar catálogo</BotaoEnviando></div>}
      </form>

      {edita && (
        <details className="card" style={{ marginTop: 16 }}><summary><b>+ Adicionar produto só para os representantes</b></summary>
          <form action={novoProduto} className="campos" style={{ marginTop: 12 }}>
            <label>Nome<input name="nome" required /></label>
            <label>Categoria<select name="categoria">{Object.entries(CATEGORIAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Uso (fechaduras)<select name="uso"><option value="">—</option>{Object.entries(USOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Código<input name="codigo" placeholder="ex.: 7007/PT" /></label>
            <label>Atacado à vista<input name="av" inputMode="decimal" /></label>
            <label>Cartão<input name="ca" inputMode="decimal" /></label>
            <label>Parcelado<input name="pa" inputMode="decimal" /></label>
            <label className="inteiro">Descrição<textarea name="descricao" rows={2} /></label>
            <div className="inteiro"><FotoInput name="foto" max={900} /></div>
            <div className="acoes inteiro"><button className="btn">Adicionar</button></div>
          </form>
          {cat.some((p) => p.origem === "sistema") && (
            <>
              <h3 style={{ marginTop: 18 }}>Produtos adicionados aqui</h3>
              <ul className="rep-materiais">{cat.filter((p) => p.origem === "sistema").map((p) => <li key={p.id}><span><b>{p.nome}</b><small className="suave">{p.codigo ?? "sem código"}</small></span>{pode(u.permissoes, "representantes", "excluir") && <Excluir acao={excluirProduto} campos={{ id: p.id }} pergunta={`Excluir ${p.nome} do catálogo dos representantes?`} />}</li>)}</ul>
            </>
          )}
        </details>
      )}

      <h2>Ajustes</h2>
      <form action={salvarAjustes} className="card campos">
        <label>Comissão padrão (%)<input name="comissao" defaultValue={String(aj.comissaoPadrao).replace(".", ",")} inputMode="decimal" disabled={!edita} /></label>
        <label>Pedido mínimo padrão (peças no total; 0 = sem mínimo)<input name="minimo" defaultValue={aj.minimoTotal} inputMode="numeric" disabled={!edita} /></label>
        <label>WhatsApp da R.G.A para os representantes<input name="whatsapp" defaultValue={aj.whatsapp} inputMode="tel" disabled={!edita} /></label>
        <label className="inteiro">Condições comerciais gerais (todos veem; cada representante pode ter as suas)<textarea name="condicoes" rows={5} defaultValue={aj.condicoes} disabled={!edita} /></label>
        {edita && <div className="acoes inteiro"><button className="btn">Salvar ajustes</button></div>}
      </form>

      <h2>Materiais para download</h2>
      <div className="card">
        {materiais.length === 0 ? <p className="suave">Nenhum material.</p> : (
          <ul className="rep-materiais">{materiais.map((m) => <li key={m.id}><span><b>{m.titulo}</b><small className="suave">{m.nome}{m.tamanho ? ` · ${(m.tamanho / 1048576).toFixed(1).replace(".", ",")} MB` : ""}</small></span><span className="acoes"><a className="btn sec peq" href={m.url || `/rep/material/${m.id}`} target="_blank" rel="noreferrer">Abrir</a>{edita && <form action={excluirMaterial}><input type="hidden" name="id" value={m.id} /><button className="btn sec peq perigo-txt">Excluir</button></form>}</span></li>)}</ul>
        )}
        {edita && (
          <form action={material} className="campos" style={{ marginTop: 12 }}>
            <label>Título<input name="titulo" placeholder="Ex.: Catálogo 2026" /></label>
            <label>Arquivo (até 4 MB)<input type="file" name="arquivo" accept=".pdf,.jpg,.jpeg,.png,.webp,.zip,.xlsx,.xls,.docx" style={{ paddingTop: 10 }} /></label>
            <label>ou link<input name="url" placeholder="https://…" /></label>
            <div className="acoes inteiro"><button className="btn sec">Adicionar material</button></div>
          </form>
        )}
      </div>

      {edita && (
        <>
          <h2>Dados da área antiga do site</h2>
          <form action={importar} className="card">
            <p className="suave">Traz representantes (com a mesma senha), pedidos, clientes, catálogo, preços, prazos, mínimos e materiais da área antiga em rgaindustria.com.br/representantes. Pode rodar de novo: nada é duplicado e nada criado aqui é apagado. {imp ? <>Última vez: <b>{dataHora(new Date(imp.valor))}</b>.</> : "Ainda não foi feito."}</p>
            <BotaoEnviando enviando="Trazendo do site…" className="btn sec">Trazer dados do site agora</BotaoEnviando>
          </form>
        </>
      )}
    </>
  );
}
