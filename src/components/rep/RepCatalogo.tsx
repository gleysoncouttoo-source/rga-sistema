"use client";
import { useEffect, useMemo, useState } from "react";
import { adicionar, lerCarrinho } from "./carrinho";

type Precos = { atacado_avista: number; cartao: number; parcelado_atacado: number };
type Linha = { key: string; variacao: string; codigo: string; precos: Precos | null; prazo: string; minimo: number | null; foto: string | null };
export type ProdutoRep = { id: string; nome: string; categoria: string; uso: string | null; acabamento: string | null; descricao: string | null; codigo: string | null; fotos: string[]; linhas: Linha[] };

export const CONDS: [keyof Precos, string][] = [["atacado_avista", "Atacado à vista"], ["cartao", "Cartão de crédito"], ["parcelado_atacado", "Parcelado atacado"]];
const CATS: Record<string, string> = { fechaduras: "Fechaduras", macanetas: "Maçanetas", acessorios: "Acessórios" };
const USOS: Record<string, string> = { externa: "Porta externa", quarto: "Porta interna", banheiro: "Banheiro", sobrepor: "Sobrepor" };
export const brl = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function lerCond(): keyof Precos {
  try { const c = localStorage.getItem("rga-rep-cond"); if (CONDS.some((x) => x[0] === c)) return c as keyof Precos; } catch {}
  return "atacado_avista";
}

function Cartao({ p, cond }: { p: ProdutoRep; cond: keyof Precos }) {
  const [k, setK] = useState(p.linhas[0]?.key ?? "");
  const l = p.linhas.find((x) => x.key === k) ?? p.linhas[0];
  const [q, setQ] = useState(String(l?.minimo || ""));
  const [ok, setOk] = useState(false);
  const [foto, setFoto] = useState(0);
  const fotos = l?.foto ? [l.foto, ...p.fotos] : p.fotos;
  const min = l?.minimo ?? 0;
  const n = parseInt(q, 10);
  const valido = Number.isInteger(n) && n > 0 && n >= min;
  function add() {
    if (!valido) return;
    adicionar(p.id, l.key, n);
    setOk(true); setTimeout(() => setOk(false), 1800);
  }
  return (
    <article className="cat-card">
      <div className="cat-foto">
        {fotos.length ? <img src={fotos[foto] ?? fotos[0]} alt={p.nome} loading="lazy" /> : <span>sem foto</span>}
        {fotos.length > 1 && <div className="cat-pontos">{fotos.slice(0, 8).map((_, i) => <button key={i} type="button" aria-label={`Foto ${i + 1}`} className={i === foto ? "sel" : ""} onClick={() => setFoto(i)} />)}</div>}
      </div>
      <div className="cat-info">
        <h3>{p.nome}</h3>
        {(l?.codigo || p.codigo) && <small className="suave">{l?.codigo || p.codigo}</small>}
        {p.linhas.length > 1 && (
          <label className="cat-var">Opção
            <select value={k} onChange={(e) => { setK(e.target.value); const nl = p.linhas.find((x) => x.key === e.target.value); setQ(String(nl?.minimo || "")); }}>
              {p.linhas.map((x) => <option key={x.key} value={x.key}>{x.variacao || x.codigo}</option>)}
            </select>
          </label>
        )}
        <div className="cat-preco">{l?.precos ? brl(l.precos[cond]) : <span className="suave" style={{ fontSize: ".9rem" }}>Preço sob consulta</span>}<small>{l?.precos ? " / un." : ""}</small></div>
        {(l?.prazo || min > 0) && <div className="cat-entrega">{l?.prazo && <span>Prazo: {l.prazo}</span>}{min > 0 && <span>Mínimo: {min} un.</span>}</div>}
        {p.descricao && <details className="cat-desc"><summary>Detalhes</summary><p>{p.descricao}</p>{p.acabamento && <p className="suave">Acabamento: {p.acabamento}</p>}</details>}
        <div className="cat-add">
          <input aria-label="Quantidade" inputMode="numeric" placeholder="Qtd." value={q} onChange={(e) => setQ(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
          <button type="button" className={"btn " + (ok ? "" : "destaque")} disabled={!valido} onClick={add}>{ok ? "Adicionado ✓" : "Adicionar"}</button>
        </div>
        {q && !valido && min > 0 && <small className="cat-erro">Mínimo de {min} unidades.</small>}
      </div>
    </article>
  );
}

export default function RepCatalogo({ produtos, minimoTotal }: { produtos: ProdutoRep[]; minimoTotal: number }) {
  const [cond, setCond] = useState<keyof Precos>("atacado_avista");
  const [cat, setCat] = useState("");
  const [uso, setUso] = useState("");
  const [busca, setBusca] = useState("");
  const [resumo, setResumo] = useState({ itens: 0, pecas: 0, total: 0 });
  useEffect(() => { setCond(lerCond()); }, []);
  useEffect(() => {
    const at = () => {
      const l = lerCarrinho();
      let pecas = 0, total = 0;
      for (const i of l) {
        const p = produtos.find((x) => x.id === i.p); const ln = p?.linhas.find((x) => x.key === i.k) ?? p?.linhas[0];
        pecas += i.q; total += i.q * (ln?.precos?.[cond] ?? 0);
      }
      setResumo({ itens: l.length, pecas, total });
    };
    at(); window.addEventListener("rga-carrinho", at); return () => window.removeEventListener("rga-carrinho", at);
  }, [produtos, cond]);
  const cats = useMemo(() => Object.keys(CATS).filter((c) => produtos.some((p) => p.categoria === c)), [produtos]);
  const usos = useMemo(() => Object.keys(USOS).filter((u) => produtos.some((p) => p.uso === u && (!cat || p.categoria === cat))), [produtos, cat]);
  const q = norm(busca.trim());
  const lista = produtos.filter((p) => (!cat || p.categoria === cat) && (!uso || p.uso === uso) && (!q || norm([p.nome, p.codigo, p.descricao, p.acabamento, ...p.linhas.map((l) => `${l.codigo} ${l.variacao}`)].join(" ")).includes(q)));
  return (
    <>
      <div className="cat-filtros">
        <label>Buscar<input type="search" placeholder="Nome ou código" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
        <label>Categoria<select value={cat} onChange={(e) => { setCat(e.target.value); setUso(""); }}><option value="">Todas</option>{cats.map((c) => <option key={c} value={c}>{CATS[c]}</option>)}</select></label>
        {usos.length > 1 && <label>Uso<select value={uso} onChange={(e) => setUso(e.target.value)}><option value="">Todos</option>{usos.map((u) => <option key={u} value={u}>{USOS[u]}</option>)}</select></label>}
        <label>Preços em<select value={cond} onChange={(e) => { const c = e.target.value as keyof Precos; setCond(c); try { localStorage.setItem("rga-rep-cond", c); } catch {} }}>{CONDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      </div>
      <p className="suave" style={{ margin: "0 0 12px" }}>{lista.length} produto(s){minimoTotal ? ` · pedido mínimo de ${minimoTotal} peças no total` : ""}</p>
      <div className="cat-grade">{lista.map((p) => <Cartao key={p.id} p={p} cond={cond} />)}</div>
      {lista.length === 0 && <div className="card suave">Nenhum produto encontrado.</div>}
      {resumo.itens > 0 && (
        <a href="/rep/pedido" className="rep-barra-pedido">
          <span><b>{resumo.itens} item(ns)</b> · {resumo.pecas} peças · {brl(resumo.total)}</span>
          <span className="btn destaque peq">Ver pedido →</span>
        </a>
      )}
    </>
  );
}
