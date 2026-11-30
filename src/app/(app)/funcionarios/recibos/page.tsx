import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { auditar, exigir } from "@/lib/auth";
import { pode } from "@/lib/permissoes";
import { brl, dataHora } from "@/lib/formato";
import { chave, dia } from "@/lib/datas";
import { mesAtual, mesValido, nomeMes } from "@/lib/despesasCusto";
import IrPara from "@/components/IrPara";
import ComprovanteInput from "@/components/ComprovanteInput";
import BotaoEnviando from "@/components/BotaoEnviando";
import Excluir from "@/components/Excluir";

const TIPOS_RECIBO = ["Salário", "Adiantamento (vale)", "Férias", "13º salário", "Rescisão", "Hora extra", "Bônus / prêmio", "Outro"];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const valorBR = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : NaN;
};
const aviso = (url: string, k: "ok" | "erro", m: string) => `${url}${url.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(m)}`;
const volta = (f: FormData) => { const v = String(f.get("voltar") || ""); return v.startsWith("/funcionarios/recibos") ? v : "/funcionarios/recibos"; };

async function anexar(form: FormData) {
  "use server";
  const u = await exigir("funcionarios", "editar");
  if (!pode(u.permissoes, "funcionarios", "ver_salario")) redirect(aviso("/funcionarios/recibos", "erro", "Seu login não tem acesso a salários."));
  const url = volta(form);
  const funcionarioId = Number(form.get("funcionarioId")) || 0;
  const quando = String(form.get("data") || "");
  const tipo = TIPOS_RECIBO.includes(String(form.get("tipo"))) ? String(form.get("tipo")) : "Outro";
  const valor = valorBR(form.get("valor"));
  const f = funcionarioId ? await db.funcionario.findUnique({ where: { id: funcionarioId } }) : null;
  if (!f) redirect(aviso(url, "erro", "Escolha o colaborador."));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(quando)) redirect(aviso(url, "erro", "Escolha o dia do pagamento."));
  if (valor == null || Number.isNaN(valor)) redirect(aviso(url, "erro", "Indique o valor pago. Ex.: 1.850,00"));
  const m = String(form.get("arq") || "").match(/^data:([\w/.+-]+);base64,(.+)$/);
  if (!m) redirect(aviso(url, "erro", "Escolha a foto ou o PDF do recibo."));
  const dados = Buffer.from(m[2], "base64");
  if (dados.length > 4.5 * 1024 * 1024) redirect(aviso(url, "erro", "Arquivo grande demais (máximo 4 MB)."));
  const d = dia(quando);
  const r = await db.reciboPagamento.create({ data: {
    funcionarioId: f.id, data: d, tipo, valor, observacao: String(form.get("obs") || "").trim().slice(0, 300) || null,
    nome: String(form.get("arqNome") || "recibo").slice(0, 120), mime: m[1], tamanho: dados.length, dados, usuario: u.nome,
  } });
  await auditar(u.nome, "anexou recibo de pagamento", `${f.nome} · ${tipo} · ${d.toLocaleDateString("pt-BR", { timeZone: "UTC" })}`);
  revalidatePath("/funcionarios/recibos"); revalidatePath(`/funcionarios/${f.id}`);
  redirect(aviso(`/funcionarios/recibos?mes=${quando.slice(0, 7)}${url.includes("f=") ? `&f=${f.id}` : ""}`, "ok", `Recibo de ${f.nome} guardado no dia ${d.toLocaleDateString("pt-BR", { timeZone: "UTC" })}.`) + `#r${r.id}`);
}

async function excluir(form: FormData) {
  "use server";
  const u = await exigir("funcionarios", "excluir");
  const r = await db.reciboPagamento.findUnique({ where: { id: Number(form.get("id")) || 0 }, include: { funcionario: true } });
  if (r) {
    await db.reciboPagamento.delete({ where: { id: r.id } });
    await auditar(u.nome, "excluiu recibo de pagamento", `${r.funcionario.nome} · ${r.tipo} · ${r.data.toLocaleDateString("pt-BR", { timeZone: "UTC" })}`);
    revalidatePath("/funcionarios/recibos");
  }
  redirect(aviso(volta(form), "ok", "Recibo excluído."));
}

export default async function Recibos({ searchParams }: { searchParams: Promise<{ mes?: string; f?: string; ok?: string; erro?: string }> }) {
  const u = await exigir("funcionarios");
  const sp = await searchParams;
  if (!pode(u.permissoes, "funcionarios", "ver_salario")) return <><h1>Recibos de pagamento</h1><div className="aviso erro">Seu login não tem acesso a salários e recibos. Peça ao diretor.</div></>;
  const edita = pode(u.permissoes, "funcionarios", "editar"), exclui = pode(u.permissoes, "funcionarios", "excluir");
  const mes = mesValido(sp.mes) ?? mesAtual();
  const fSel = Number(sp.f) || null;
  const [a, m] = mes.split("-").map(Number);
  const inicio = new Date(Date.UTC(a, m - 1, 1)), fim = new Date(Date.UTC(a, m, 1));

  const [funcs, recibos] = await Promise.all([
    db.funcionario.findMany({ orderBy: [{ ativo: "desc" }, { nome: "asc" }], select: { id: true, nome: true, ativo: true } }),
    db.reciboPagamento.findMany({
      where: { data: { gte: inicio, lt: fim }, ...(fSel ? { funcionarioId: fSel } : {}) },
      select: { id: true, data: true, tipo: true, valor: true, observacao: true, nome: true, mime: true, tamanho: true, usuario: true, criadoEm: true, funcionario: { select: { id: true, nome: true } } },
      orderBy: [{ data: "desc" }, { criadoEm: "desc" }],
    }),
  ]);
  const sel = fSel ? funcs.find((f) => f.id === fSel) : null;

  // por dia
  const dias = new Map<string, typeof recibos>();
  for (const r of recibos) { const k = chave(r.data); dias.set(k, [...(dias.get(k) ?? []), r]); }
  // por colaborador
  const porPessoa = new Map<number, { nome: string; n: number; total: number; ultimo: Date }>();
  for (const r of recibos) {
    const p = porPessoa.get(r.funcionario.id) ?? { nome: r.funcionario.nome, n: 0, total: 0, ultimo: r.data };
    p.n++; p.total += r.valor ?? 0; if (r.data > p.ultimo) p.ultimo = r.data;
    porPessoa.set(r.funcionario.id, p);
  }
  const total = recibos.reduce((s, r) => s + (r.valor ?? 0), 0);

  const hoje = mesAtual();
  const meses: string[] = [];
  for (let i = 0; i < 12; i++) meses.push(new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 - i, 15)).toISOString().slice(0, 7));
  if (!meses.includes(mes)) meses.push(mes);
  const link = (mm: string, f: number | null) => `/funcionarios/recibos?mes=${mm}${f ? `&f=${f}` : ""}`;
  const base = link(mes, fSel);
  const hojeDia = chave(dia());
  const diaPadrao = mes === hoje ? hojeDia : `${mes}-01`;

  return (
    <>
      <div className="topo">
        <h1 style={{ margin: 0 }}>Recibos de pagamento</h1>
        <div className="acoes">
          <IrPara rotulo="Mês" valor={base} opcoes={meses.map((x) => ({ href: link(x, fSel), nome: nomeMes(x) }))} />
          <IrPara rotulo="Colaborador" valor={base} opcoes={[{ href: link(mes, null), nome: "Todos" }, ...funcs.map((f) => ({ href: link(mes, f.id), nome: f.nome + (f.ativo ? "" : " (desligado)") }))]} />
        </div>
      </div>
      {sp.ok && <div className="aviso ok">{sp.ok}</div>}
      {sp.erro && <div className="aviso erro">{sp.erro}</div>}

      {edita && (
        <details className="card recibo-novo" open>
          <summary><b>+ Anexar recibo</b> <span className="suave">foto do recibo assinado ou PDF</span></summary>
          <form action={anexar} className="campos recibo-form" style={{ marginTop: 14 }}>
            <input type="hidden" name="voltar" value={base} />
            <div className="inteiro"><ComprovanteInput cameraDireta /></div>
            <label>Colaborador
              <select name="funcionarioId" defaultValue={fSel ?? ""} required>
                <option value="" disabled>Escolha…</option>
                {funcs.filter((f) => f.ativo || f.id === fSel).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select>
            </label>
            <label className="campo-valor">Valor pago (R$)<input name="valor" inputMode="decimal" placeholder="0,00" required /></label>
            <label>Dia do pagamento <span className="suave" style={{ fontWeight: 400 }}>(hoje; mude se precisar)</span><input type="date" name="data" defaultValue={diaPadrao} max={hojeDia} required /></label>
            <label>Tipo
              <select name="tipo" defaultValue="Salário">{TIPOS_RECIBO.map((t) => <option key={t}>{t}</option>)}</select>
            </label>
            <label className="inteiro">Observação (opcional)<input name="obs" maxLength={300} placeholder="Ex.: 1ª quinzena, pago no Pix" /></label>
            <div className="inteiro" style={{ display: "flex", justifyContent: "flex-end" }}>
              <BotaoEnviando enviando="Guardando…">Guardar recibo</BotaoEnviando>
            </div>
          </form>
        </details>
      )}

      <div className="grade">
        <div className="kpi"><div className="r">Recibos em {nomeMes(mes)}{sel ? ` · ${sel.nome}` : ""}</div><div className="v">{recibos.length}</div></div>
        <div className="kpi"><div className="r">Dias com pagamento</div><div className="v">{dias.size}</div></div>
        {!sel && <div className="kpi"><div className="r">Colaboradores com recibo</div><div className="v">{porPessoa.size}</div><div className="r">de {funcs.filter((f) => f.ativo).length} ativos</div></div>}
        <div className="kpi"><div className="r">Valor dos recibos</div><div className="v">{brl(total)}</div><div className="r">só os que têm valor preenchido</div></div>
      </div>

      {!sel && porPessoa.size > 0 && (
        <>
          <h2>Por colaborador</h2>
          <div className="card tabela">
            <table>
              <thead><tr><th>Colaborador</th><th className="n">Recibos</th><th className="n">Valor</th><th>Último pagamento</th></tr></thead>
              <tbody>{[...porPessoa.entries()].sort((x, y) => x[1].nome.localeCompare(y[1].nome)).map(([id, p]) => (
                <tr key={id}><td><Link href={link(mes, id)}>{p.nome}</Link></td><td className="n">{p.n}</td><td className="n">{p.total ? brl(p.total) : "—"}</td><td>{p.ultimo.toLocaleDateString("pt-BR", { timeZone: "UTC" })}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}

      <h2>Por dia{sel ? ` · ${sel.nome}` : ""}</h2>
      {dias.size === 0 ? <div className="card"><p className="suave" style={{ margin: 0 }}>Nenhum recibo em {nomeMes(mes)}{sel ? ` para ${sel.nome}` : ""}.</p></div> : (
        [...dias.entries()].map(([k, lista]) => {
          const d = dia(k);
          return (
            <div className="card recibo-dia" key={k}>
              <div className="recibo-dia-topo">
                <b>{d.toLocaleDateString("pt-BR", { timeZone: "UTC" })}</b> <span className="suave">{SEMANA[d.getUTCDay()]} · {lista.length} recibo(s)</span>
              </div>
              <ul className="recibo-lista">
                {lista.map((r) => {
                  const href = `/funcionarios/recibos/arquivo/${r.id}`;
                  const foto = r.mime.startsWith("image/");
                  return (
                    <li key={r.id} id={`r${r.id}`}>
                      <a href={href} target="_blank" rel="noopener" className="recibo-mini" title="Abrir o recibo">
                        {foto ? <img src={href} alt="" loading="lazy" /> : <span>PDF</span>}
                      </a>
                      <div className="recibo-info">
                        <div><b>{r.funcionario.nome}</b> <span className="selo">{r.tipo}</span> {r.valor ? <b className="recibo-valor">{brl(r.valor)}</b> : null}</div>
                        {r.observacao && <div className="suave" style={{ fontSize: ".88rem" }}>{r.observacao}</div>}
                        <div className="suave" style={{ fontSize: ".78rem" }}>Anexado por {r.usuario ?? "—"} em {dataHora(r.criadoEm)}</div>
                      </div>
                      <div className="recibo-acoes">
                        <a className="btn sec peq" href={href} target="_blank" rel="noopener">Abrir</a>
                        {exclui && <Excluir acao={excluir} campos={{ id: r.id, voltar: base }} pergunta={`Excluir o recibo de ${r.funcionario.nome} (${r.tipo})?`} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })
      )}
      <p className="suave">Os recibos ficam guardados no sistema, separados pelo dia do pagamento e por colaborador. Só quem vê salários abre os arquivos.</p>
    </>
  );
}
