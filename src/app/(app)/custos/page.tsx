import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { auditar, exigir } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { custoHora, lerConfig } from "@/lib/config";
import { custosHoraReais } from "@/lib/folha";
import { brl, num, pecasHora } from "@/lib/formato";
import { custosUnitarios, lerCfgLucro, tempoTxt } from "@/lib/custoProduto";
import { nomeMes } from "@/lib/despesasCusto";
import { calculadoraPeso } from "@/lib/pesoPartes";
import TabelaPesos from "@/components/TabelaPesos";
import IrParaFoto from "@/components/IrParaFoto";

async function salvarConfig(form: FormData) {
  "use server";
  const u = await exigir("custos", "editar");
  for (const chave of ["horasMes", "encargosPct", "minutosMinimoRecorde", "moPctPlanilha", "custoExtraPct"]) {
    const v = Number(String(form.get(chave) ?? "").replace(",", "."));
    if (Number.isFinite(v) && v >= 0) await db.configuracao.upsert({ where: { chave }, update: { valor: String(v) }, create: { chave, valor: String(v) } });
  }
  await auditar(u.nome, "alterou parâmetros de custo");
  revalidatePath("/custos");
  revalidatePath("/lucros");
}

export default async function Custos({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const u = await exigir("custos");
  const sp = await searchParams;
  const cfg = await lerConfig();
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const [etapas, funcs, aps, reais] = await Promise.all([
    db.etapa.findMany({ orderBy: { ordem: "asc" }, include: { operacoes: { where: { ativo: true }, orderBy: { nome: "asc" } } } }),
    db.funcionario.findMany({ where: { ativo: true, salario: { not: null } } }),
    db.apontamento.findMany({ where: { data: { gte: desde } } }),
    custosHoraReais(),
  ]);

  // custo da hora médio de quem trabalha em cada setor (ou da fábrica, se o setor não tiver ninguém)
  // custo real da hora da última folha fechada (cartão de ponto); sem folha fechada, salário ÷ horas/mês
  const horas = funcs.map((f) => ({ setor: f.setor, ch: reais.get(f.id) ?? custoHora(f.salario, cfg, f)! }));
  const media = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
  const chFabrica = media(horas.map((h) => h.ch));
  const chSetor = (s: string) => media(horas.filter((h) => h.setor === s).map((h) => h.ch)) ?? chFabrica;

  // custo real dos últimos 30 dias por operação = soma do custo do tempo ÷ peças boas
  const real = new Map<number, { custo: number; pecas: number; semSalario: boolean }>();
  for (const a of aps) {
    const r = real.get(a.operacaoId) ?? { custo: 0, pecas: 0, semSalario: false };
    if (a.custoHora == null) r.semSalario = true;
    else r.custo += (a.custoHora * a.minutos) / 60;
    r.pecas += a.quantidade;
    real.set(a.operacaoId, r);
  }
  const edita = pode(u.permissoes, "custos", "editar");

  // custo médio de cada produto: mão de obra real da semana (7 dias) e do mês (30 dias) + material + despesas
  const cfgL = await lerCfgLucro();
  const [cSemana, cMes, produtos, feitos] = await Promise.all([
    custosUnitarios(cfgL, 7), custosUnitarios(cfgL, 30),
    db.item.findMany({ where: { ativo: true, tipo: "produto" }, select: { id: true, codigo: true, nome: true, foto: true, passos: { select: { id: true }, orderBy: { ordem: "desc" }, take: 1 } }, orderBy: { codigo: "asc" } }),
    db.apontamento.groupBy({ by: ["passoId"], where: { data: { gte: desde }, passoId: { not: null } }, _sum: { quantidade: true } }),
  ]);
  const aps7 = await db.apontamento.groupBy({ by: ["passoId"], where: { data: { gte: new Date(Date.now() - 7 * 86_400_000) }, passoId: { not: null } }, _sum: { quantidade: true } });
  // peso e gasto de cada parte do produto escolhido (formato da planilha)
  const todos = await db.item.findMany({ select: { id: true, codigo: true, nome: true, tipo: true, origem: true, unidade: true, precoCompra: true, pesoUnitKg: true, foto: true, ativo: true, componentes: { select: { filhoId: true, quantidade: true } } } });
  const pesos = calculadoraPeso(todos);
  const escolhiveis = todos.filter((i) => i.ativo && (i.tipo === "produto" || i.tipo === "conjunto")).sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === "conjunto" ? -1 : 1) || (a.codigo ?? "").localeCompare(b.codigo ?? ""));
  const pSel = escolhiveis.find((i) => i.id === Number(sp.p)) ?? escolhiveis.find((i) => i.codigo === "CJ-EXT") ?? escolhiveis[0];
  const tab = pSel ? pesos.partes(pSel.id) : null;
  const montados = (l: typeof feitos, pid?: number) => (pid ? l.find((x) => x.passoId === pid)?._sum.quantidade ?? 0 : 0);

  return (
    <>
      <h1>Custos</h1>
      <div className="card">
        <b>Parâmetros</b>
        <form action={salvarConfig} className="campos" style={{ marginTop: 12 }}>
          <label>Horas trabalhadas por mês<input name="horasMes" type="number" step="any" defaultValue={cfg.horasMes} disabled={!edita} /></label>
          <label>Encargos padrão (%) — para quem não tem os próprios<input name="encargosPct" type="number" step="any" defaultValue={cfg.encargosPct} disabled={!edita} /></label>
          <label>Tempo mínimo para valer recorde (min)<input name="minutosMinimoRecorde" type="number" step="any" defaultValue={cfg.minutosMinimoRecorde} disabled={!edita} /></label>
          <label>Mão de obra da planilha (% do material) — só para produto ainda sem nenhuma operação medida<input name="moPctPlanilha" type="number" step="any" defaultValue={cfgL.moPctPlanilha} disabled={!edita} /></label>
          <label>Energia e frete (% sobre o material) — só enquanto não houver contas pagas marcadas<input name="custoExtraPct" type="number" step="any" defaultValue={cfgL.custoExtraPct} disabled={!edita} /></label>
          {edita && <div className="inteiro"><button className="btn">Salvar parâmetros</button></div>}
        </form>
        <p className="suave" style={{ marginBottom: 0 }}>
          Custo da hora = custo real da última folha fechada (salário, extras, encargos e benefícios ÷ horas batidas no ponto). Quem ainda não tem folha fechada: (salário × (1 + encargos do colaborador) + benefícios) ÷ horas/mês. Os encargos de cada um ficam na ficha do colaborador. Custo por peça = custo da hora ÷ peças por hora.
          Quando a folha de pagamento entrar no sistema, os encargos e as provisões de 13º, férias e rescisão serão calculados por ela.
        </p>
      </div>
      <h2>Peso e gasto de cada parte</h2>
      <p className="suave">Igual à planilha de custos: peso de cada peça × preço do kg da matéria-prima. Muda sozinho quando o preço de uma matéria-prima muda (compra recebida, cotação ou Matéria-prima) ou quando o peso de uma peça é alterado na tela da peça.</p>
      <div className="card tabela">
        {pSel && <div style={{ maxWidth: 460, marginBottom: 8 }}><IrParaFoto valor={`/custos?p=${pSel.id}`} opcoes={escolhiveis.map((i) => ({ valor: `/custos?p=${i.id}`, titulo: i.codigo ?? i.nome, sub: i.nome, foto: i.foto, grupo: i.tipo === "conjunto" ? "Corpos" : "Fechaduras" }))} /></div>}
        {tab && pSel && <TabelaPesos grupos={tab.grupos} peso={tab.peso} gasto={tab.gasto} unidade={pSel.tipo === "produto" ? "fechadura" : "unidade"} />}
      </div>

      <h2>Custo médio por produto</h2>
      <p className="suave">
        Material da estrutura + mão de obra real dos lançamentos da semana (últimos 7 dias) e do mês (últimos 30 dias) + despesas{cfgL.custoExtraUnidade ? ` + ${brl(cfgL.custoExtraUnidade)} por unidade` : ""}. Operação sem lançamento no período usa o tempo do recorde; produto sem nenhuma operação medida usa a mão de obra da planilha ({num(cfgL.moPctPlanilha)}% do material) até ter medição.{" "}
        {(() => { const r = cSemana.rateio; return r.modo === "tempo"
          ? <>Despesas = contas pagas de {nomeMes(r.mes)} marcadas em <a href="/custos/despesas">Contas no custo</a>, divididas pelo tempo de produção: {brl(r.noCusto, 0)} ÷ {num(r.horas, 1)} h = <b>{brl(r.porHora)} por hora</b> × o tempo de cada fechadura.</>
          : r.modo === "igual"
          ? <>Despesas = contas pagas de {nomeMes(r.mes)} marcadas em <a href="/custos/despesas">Contas no custo</a> ÷ {num(r.un)} fechaduras = <b>{brl(r.porUnidade)}</b> por fechadura (dividido igual porque {r.semTempo.slice(0, 3).join(", ")} ainda não tem tempo de produção).</>
          : <>Despesas (energia e frete) = {num(cfgL.custoExtraPct, 1)}% sobre o material, até ter contas pagas marcadas em <a href="/custos/despesas">Contas no custo</a>.</>; })()}
      </p>
      <div className="card tabela">
        <table>
          <thead><tr><th>Produto</th><th className="n">Tempo</th><th className="n">Material</th><th className="n">Despesas</th><th className="n">MO semana</th><th className="n"><b>Custo semana</b></th><th className="n">MO mês</th><th className="n"><b>Custo mês</b></th><th className="n">Variação</th><th className="n">Montados semana / mês</th></tr></thead>
          <tbody>{produtos.map((p) => {
            const s = cSemana(p.id), m = cMes(p.id);
            const v = m.total ? ((s.total - m.total) / m.total) * 100 : null;
            return (
              <tr key={p.id}>
                <td><a href={`/produtos/${p.id}`} className="com-foto" style={{ color: "inherit" }}><span className="mini">{p.foto ? <img src={p.foto} alt="" /> : "sem foto"}</span><span className="t"><b>{p.codigo}</b><small>{p.nome}</small></span></a></td>
                <td className="n" style={{ whiteSpace: "nowrap" }}>{tempoTxt(m.seg)}</td>
                <td className="n">{brl(m.material)}</td>
                <td className="n">{brl(m.despesas + m.extra)}</td>
                <td className="n">{brl(s.mo, 3)}{s.moEstimado && <div className="suave" style={{ fontSize: ".75rem" }}>{num(cfgL.moPctPlanilha)}% planilha</div>}</td>
                <td className="n"><b>{brl(s.total)}</b></td>
                <td className="n">{brl(m.mo, 3)}{m.moEstimado && <div className="suave" style={{ fontSize: ".75rem" }}>{num(cfgL.moPctPlanilha)}% planilha</div>}</td>
                <td className="n"><b>{brl(m.total)}</b></td>
                <td className="n" style={{ color: v == null || Math.abs(v) < 0.5 ? undefined : v > 0 ? "var(--erro)" : "var(--ok)" }}>{v == null ? "—" : `${v > 0 ? "+" : ""}${num(v, 1)}%`}</td>
                <td className="n">{num(montados(aps7, p.passos[0]?.id))} / {num(montados(feitos, p.passos[0]?.id))}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>

      <h2>Mão de obra por operação</h2>
      {chFabrica == null && <div className="aviso alerta">Nenhum funcionário ativo tem salário cadastrado. Cadastre os salários em Funcionários para ver os custos.</div>}
      {etapas.map((e) => {
        const ch = chSetor(e.nome);
        return (
          <div className="card tabela" key={e.id}>
            <b>{e.nome}</b> <span className="suave">· custo da hora médio do setor {brl(ch)}</span>
            <table>
              <thead><tr><th>Operação</th><th className="n">Recorde (peças/h)</th><th className="n">MO/peça no recorde</th><th className="n">MO por 1.000 pçs</th><th className="n">MO/peça real (30 dias)</th><th className="n">Peças (30 dias)</th></tr></thead>
              <tbody>{e.operacoes.map((o) => {
                const ph = pecasHora(o.recordeSegPorPeca);
                const noRecorde = ch != null && ph ? ch / ph : null;
                const r = real.get(o.id);
                const custoReal = r && r.pecas && !r.semSalario ? r.custo / r.pecas : null;
                return (
                  <tr key={o.id}>
                    <td>{o.nome}</td>
                    <td className="n">{num(ph)}</td>
                    <td className="n">{brl(noRecorde, 4)}</td>
                    <td className="n">{brl(noRecorde != null ? noRecorde * 1000 : null)}</td>
                    <td className="n">{r?.semSalario ? <span className="selo alerta">falta salário</span> : brl(custoReal, 4)}</td>
                    <td className="n">{num(r?.pecas)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        );
      })}
      <p className="suave">O custo completo de cada produto (material + esta mão de obra + despesas) e o lucro que cada um deixa estão em <a href="/lucros">Lucros</a>.</p>
    </>
  );
}
