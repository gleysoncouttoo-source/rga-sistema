import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { db } from "@/lib/db";
import { exigir, auditar } from "@/lib/auth";
import { dataHora } from "@/lib/formato";
import AbasVendas from "@/components/AbasVendas";
import { configShopee } from "@/lib/shopeeApi";
import {
  situacaoOferta, ligarOferta, ligarChat, mudarDias, mudarModelo, duplicarOfertas, desativarProximasDoSistema, listarOfertas, duplicarSeAntigo,
} from "@/lib/shopeeOferta";

export const maxDuration = 300;

const ehDiretor = (u: { perfil: { nome: string } }) => u.perfil.nome === "Diretor";
const hora = (seg: number) => new Date(seg * 1000).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function salvar(form: FormData) {
  "use server";
  const u = await exigir("vendas");
  if (!ehDiretor(u)) redirect("/vendas/oferta-relampago?erro=" + encodeURIComponent("Só o Diretor pode mexer na oferta relâmpago automática."));
  const antes = await situacaoOferta();
  const ligada = form.get("ligada") === "1";
  await mudarDias(Number(form.get("dias")) || 2);
  await mudarModelo(String(form.get("modelo") ?? ""));
  let msg = "Salvo.";
  if (ligada !== antes.ligada) {
    await ligarOferta(ligada);
    await auditar(u.nome, ligada ? "ligou a oferta relâmpago automática da Shopee" : "desligou a oferta relâmpago automática da Shopee");
    if (ligada) {
      const r = await duplicarOfertas(true);
      msg = r.erro ? "" : `Ligada. ${r.criadas} oferta(s) criada(s) agora${r.avisos.length ? ` · ${r.avisos.join(" · ")}` : ""}.`;
      if (r.erro) redirect("/vendas/oferta-relampago?erro=" + encodeURIComponent("Ligada, mas a primeira tentativa falhou: " + r.erro));
    } else {
      let n = 0;
      try { n = await desativarProximasDoSistema(); } catch { /* loja desconectada */ }
      msg = `Desligada. ${n ? `${n} oferta(s) futura(s) criada(s) pelo sistema foram desativadas na Shopee.` : "Nenhuma oferta nova será criada."}`;
    }
  }
  redirect("/vendas/oferta-relampago?ok=" + encodeURIComponent(msg));
}

async function criarAgora() {
  "use server";
  const u = await exigir("vendas");
  if (!ehDiretor(u)) redirect("/vendas/oferta-relampago?erro=" + encodeURIComponent("Só o Diretor pode criar as ofertas."));
  const r = await duplicarOfertas(true);
  await auditar(u.nome, "criou ofertas relâmpago na Shopee pelo sistema", `${r.criadas} oferta(s)`);
  if (r.erro) redirect("/vendas/oferta-relampago?erro=" + encodeURIComponent(r.erro));
  redirect("/vendas/oferta-relampago?ok=" + encodeURIComponent(`${r.criadas} oferta(s) criada(s)${r.avisos.length ? ` · ${r.avisos.join(" · ")}` : ""}.`));
}

async function salvarChat(form: FormData) {
  "use server";
  const u = await exigir("vendas");
  if (!ehDiretor(u)) redirect("/vendas/oferta-relampago?erro=" + encodeURIComponent("Só o Diretor pode mexer na resposta automática do chat."));
  const ligado = form.get("chat") === "1";
  await ligarChat(ligado);
  await auditar(u.nome, ligado ? "ligou a resposta automática do chat da Shopee" : "desligou a resposta automática do chat da Shopee");
  revalidatePath("/vendas/oferta-relampago");
  redirect("/vendas/oferta-relampago?ok=" + encodeURIComponent(ligado ? "Resposta automática ligada. Ela começa a valer quando a Shopee liberar o chat para o app." : "Resposta automática desligada."));
}

const STATUS: Record<number, string> = { 0: "Apagada", 1: "Ativa", 2: "Desativada", 3: "Recusada pela Shopee" };

export default async function OfertaRelampago({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const u = await exigir("vendas");
  const { erro, ok } = await searchParams;
  const diretor = ehDiretor(u);
  if (await duplicarSeAntigo()) after(() => duplicarOfertas().catch(() => undefined));
  const [cfg, con, criadas] = await Promise.all([
    situacaoOferta(),
    db.shopeeConexao.findUnique({ where: { id: 1 }, select: { nomeLoja: true } }),
    db.shopeeOfertaCriada.findMany({ orderBy: { inicio: "desc" }, take: 200 }),
  ]);
  const conectada = !!configShopee() && !!con;
  let ofertas: Awaited<ReturnType<typeof listarOfertas>> = [];
  let erroLista = "";
  if (conectada) {
    try { ofertas = await listarOfertas(); } catch (e) { erroLista = e instanceof Error ? e.message : String(e); }
  }
  const nossas = new Map(criadas.map((c) => [c.flashSaleId, c]));
  const agora = Date.now() / 1000;
  const proximas = ofertas.filter((o) => o.end_time > agora && o.status !== 0).sort((a, b) => a.start_time - b.start_time);
  const modelos = ofertas.filter((o) => o.status === 1 && !nossas.has(String(o.flash_sale_id))).sort((a, b) => b.start_time - a.start_time).slice(0, 30);

  return (
    <>
      <h1>Vendas</h1>
      <AbasVendas ativo="oferta-relampago" />
      {erro && <div className="aviso erro">{erro}</div>}
      {ok && <div className="aviso ok">{ok}</div>}

      <div className="card">
        <div className="topo" style={{ marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>Oferta Relâmpago automática</h2>
          {cfg.ligada ? <span className="selo ok">Ligada</span> : <span className="selo">Desligada</span>}
        </div>
        <p className="suave">O sistema copia a última Oferta Relâmpago que você fez na loja (mesmos produtos, preços, estoque da oferta e limite por cliente) para todos os próximos horários livres da Shopee.
          Ele confere uma vez por dia e sempre que alguém abre esta tela. Para mudar preço ou produto, faça uma oferta nova no Seller Centre: o sistema passa a repetir a nova.</p>
        {!conectada && <div className="aviso erro">A loja da Shopee ainda não está conectada. Conecte em Vendas → Shopee para a oferta automática funcionar.</div>}
        {diretor ? (
          <form action={salvar} className="campos" style={{ alignItems: "end" }}>
            <label>Oferta automática
              <select name="ligada" defaultValue={cfg.ligada ? "1" : "0"}>
                <option value="1">Ligada</option>
                <option value="0">Desligada</option>
              </select>
            </label>
            <label>Criar com antecedência de
              <select name="dias" defaultValue={String(cfg.dias)}>
                {[1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>{d} dia{d > 1 ? "s" : ""}</option>)}
              </select>
            </label>
            <label>Oferta a copiar
              <select name="modelo" defaultValue={cfg.modeloFixo ?? ""}>
                <option value="">A mais recente feita na loja</option>
                {modelos.map((o) => <option key={o.flash_sale_id} value={String(o.flash_sale_id)}>{hora(o.start_time)} · {o.enabled_item_count ?? o.item_count ?? 0} produto(s)</option>)}
              </select>
            </label>
            <button className="btn">Salvar</button>
          </form>
        ) : <p className="suave" style={{ marginBottom: 0 }}>Só o Diretor pode ligar ou desligar a oferta automática.</p>}
        {diretor && conectada && (
          <form action={criarAgora} style={{ marginTop: 10 }}><button className="btn sec">Criar as ofertas que faltam agora</button></form>
        )}
        {cfg.ultima && (
          <p className="suave" style={{ marginBottom: 0, marginTop: 12 }}>
            Última conferência: <b>{dataHora(new Date(cfg.ultima.quando))}</b> · {cfg.ultima.criadas} oferta(s) criada(s), {cfg.ultima.itens} produto(s).
            {cfg.ultima.erro && <span className="selo erro" style={{ marginLeft: 6 }}>{cfg.ultima.erro}</span>}
            {cfg.ultima.avisos.length > 0 && <><br />{cfg.ultima.avisos.join(" · ")}</>}
          </p>
        )}
      </div>

      <div className="card tabela">
        <h2 style={{ marginTop: 0 }}>Próximas ofertas na loja{con?.nomeLoja ? ` · ${con.nomeLoja}` : ""}</h2>
        {erroLista && <div className="aviso erro">Não consegui ler as ofertas da Shopee: {erroLista}</div>}
        {!conectada ? <p className="suave">Aparece aqui quando a loja estiver conectada.</p> : proximas.length === 0 && !erroLista ? <p className="suave">Nenhuma oferta marcada.</p> : (
          <table>
            <thead><tr><th>Horário</th><th>Até</th><th className="n">Produtos</th><th>Situação</th><th>Quem criou</th></tr></thead>
            <tbody>{proximas.map((o) => {
              const n = nossas.get(String(o.flash_sale_id));
              return (
                <tr key={o.flash_sale_id}>
                  <td>{hora(o.start_time)}{o.start_time <= agora && <span className="selo ok" style={{ marginLeft: 6 }}>Acontecendo</span>}</td>
                  <td>{hora(o.end_time)}</td>
                  <td className="n">{o.enabled_item_count ?? 0}{o.item_count && o.item_count !== o.enabled_item_count ? ` de ${o.item_count}` : ""}</td>
                  <td><span className={`selo ${o.status === 1 ? "ok" : o.status === 3 ? "erro" : ""}`}>{STATUS[o.status] ?? o.status}</span>
                    {n?.falhas && <span className="selo alerta" style={{ marginLeft: 6 }} title={n.falhas}>{n.falhas.split("\n").length} recusado(s)</span>}</td>
                  <td>{n ? <span className="selo alerta">Sistema</span> : "Loja (manual)"}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div className="topo" style={{ marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>Resposta automática do chat</h2>
          <span className="selo alerta">Aguardando liberação da Shopee</span>
        </div>
        <p className="suave">O sistema vai ler as conversas da loja, aprender o seu jeito de responder e responder sozinho.
          Pedido de devolução: orienta o cliente a pedir pela Central de Ajuda, do jeito que você costuma responder.
          Só fica para você responder quando o cliente <b>recebeu errado e já passou do prazo de devolução</b>.</p>
        <p className="suave">A Shopee só libera o chat para o app quando o pedido é feito pelo <b>Gerente de Contas da loja</b>. Enquanto não liberar, este botão fica guardado e nada é respondido.</p>
        {diretor ? (
          <form action={salvarChat} className="campos" style={{ alignItems: "end" }}>
            <label>Resposta automática
              <select name="chat" defaultValue={cfg.chatLigado ? "1" : "0"}>
                <option value="1">Ligada</option>
                <option value="0">Desligada</option>
              </select>
            </label>
            <button className="btn">Salvar</button>
          </form>
        ) : <p className="suave" style={{ marginBottom: 0 }}>Só o Diretor pode ligar ou desligar.</p>}
      </div>
    </>
  );
}
