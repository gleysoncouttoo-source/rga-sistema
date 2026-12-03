"use client";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { lerCarrinho, salvarCarrinho, type ItemCarrinho } from "./carrinho";
import { CONDS, brl, lerCond, type ProdutoRep } from "./RepCatalogo";

type Cliente = { id: number; nome: string; documento: string; cidade: string; contato: string };
type Acao = (s: { erro?: string } | null, f: FormData) => Promise<{ erro?: string } | null>;

function Enviar({ desab }: { desab: boolean }) {
  const { pending } = useFormStatus();
  return <button className="btn destaque" disabled={desab || pending}>{pending ? "Enviando…" : "Enviar pedido para a R.G.A"}</button>;
}

export default function RepPedidoForm({ acao, produtos, clientes, minimoTotal }: { acao: Acao; produtos: ProdutoRep[]; clientes: Cliente[]; minimoTotal: number }) {
  const [itens, setItens] = useState<ItemCarrinho[]>([]);
  const [pronto, setPronto] = useState(false);
  const [cond, setCond] = useState("atacado_avista");
  const [cid, setCid] = useState(clientes.length ? "" : "novo");
  const [estado, enviar] = useActionState(acao, null);
  const [semNet, setSemNet] = useState(false);
  useEffect(() => { setItens(lerCarrinho()); setCond(lerCond()); setPronto(true); }, []);
  const mudar = (l: ItemCarrinho[]) => { setItens(l); salvarCarrinho(l); };
  const linhas = itens.map((i, idx) => {
    const p = produtos.find((x) => x.id === i.p);
    const l = p?.linhas.find((x) => x.key === i.k) ?? (p && p.linhas.length === 1 ? p.linhas[0] : undefined);
    return { i, idx, p, l, preco: l?.precos?.[cond as "cartao"] ?? null };
  });
  const validas = linhas.filter((x) => x.p && x.l && x.i.q > 0);
  const pecas = validas.reduce((s, x) => s + x.i.q, 0);
  const total = validas.reduce((s, x) => s + x.i.q * (x.preco ?? 0), 0);
  const falta = Math.max(0, minimoTotal - pecas);
  const cli = clientes.find((c) => String(c.id) === cid);
  if (!pronto) return <div className="card suave">Carregando…</div>;
  if (!itens.length) return <div className="card"><p>O pedido está vazio.</p><a className="btn destaque" href="/rep">Escolher produtos no catálogo</a></div>;
  return (
    <form action={enviar} onSubmit={(e) => { if (!navigator.onLine) { e.preventDefault(); setSemNet(true); } else setSemNet(false); }}>
      {semNet && <div className="aviso erro">Sem internet agora. O pedido continua guardado aqui no aparelho: envie quando a conexão voltar.</div>}
      <input type="hidden" name="itens" value={JSON.stringify(validas.map((x) => x.i))} />
      <div className="card tabela">
        <table className="rep-itens">
          <thead><tr><th>Produto</th><th className="n">Qtd.</th><th className="n">Preço</th><th className="n">Total</th><th /></tr></thead>
          <tbody>
            {linhas.map(({ i, idx, p, l, preco }) => (
              <tr key={idx}>
                <td>
                  <div className="com-foto">
                    <span className="mini">{(l?.foto || p?.fotos[0]) ? <img src={l?.foto || p!.fotos[0]} alt="" /> : null}</span>
                    <span className="t">{p ? p.nome : "Produto que saiu do catálogo"}<small>{[l?.codigo, l?.variacao].filter(Boolean).join(" · ")}{l?.minimo ? ` · mínimo ${l.minimo}` : ""}</small></span>
                  </div>
                </td>
                <td className="n" data-l="Qtd."><input aria-label="Quantidade" inputMode="numeric" value={i.q} style={{ width: 84, textAlign: "right" }}
                  onChange={(e) => { const q = parseInt(e.target.value.replace(/\D/g, "") || "0", 10); mudar(itens.map((x, j) => (j === idx ? { ...x, q: Math.max(0, q) } : x))); }} /></td>
                <td className="n" data-l="Preço">{brl(preco)}</td>
                <td className="n" data-l="Total"><b>{preco != null ? brl(preco * i.q) : "—"}</b></td>
                <td className="n"><button type="button" className="btn sec peq perigo-txt" onClick={() => mudar(itens.filter((_, j) => j !== idx))}>Tirar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="rep-totais"><span>{validas.length} item(ns) · <b>{pecas} peças</b></span><span>Total: <b>{brl(total)}</b></span></div>
        {falta > 0 && <div className="aviso alerta" style={{ marginTop: 10 }}>O pedido mínimo é de {minimoTotal} peças no total. Faltam {falta}.</div>}
        {linhas.some((x) => !x.p || !x.l) && <div className="aviso alerta">Um produto saiu do catálogo e não vai no pedido.</div>}
        {linhas.some((x) => x.l?.minimo && x.i.q < x.l.minimo) && <div className="aviso alerta">Há item abaixo da quantidade mínima.</div>}
        <div className="acoes" style={{ marginTop: 10 }}><a className="btn sec peq" href="/rep">+ Adicionar produtos</a><button type="button" className="btn sec peq" onClick={() => { if (confirm("Esvaziar o pedido?")) mudar([]); }}>Esvaziar</button></div>
      </div>

      <div className="card campos-rep">
        <label>Condição de pagamento
          <select name="condicao" value={cond} onChange={(e) => { setCond(e.target.value); try { localStorage.setItem("rga-rep-cond", e.target.value); } catch {} }}>
            {CONDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </label>
        <label>Cliente
          <select name="clienteId" value={cid === "novo" ? "" : cid} onChange={(e) => setCid(e.target.value || "novo")} required={false}>
            <option value="">{clientes.length ? "Escolha o cliente…" : "Novo cliente"}</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.cidade ? ` · ${c.cidade}` : ""}</option>)}
          </select>
        </label>
        {clientes.length > 0 && cid !== "novo" && !cli && <button type="button" className="btn sec peq" onClick={() => setCid("novo")} style={{ alignSelf: "end" }}>+ Novo cliente</button>}
        {(cid === "novo" || cli) && (
          <>
            <label>Nome da loja ou cliente<input name="clienteNome" required defaultValue={cli?.nome ?? ""} key={`n${cid}`} readOnly={!!cli} /></label>
            <label>CPF/CNPJ<input name="clienteDocumento" defaultValue={cli?.documento ?? ""} key={`d${cid}`} /></label>
            <label>Cidade<input name="clienteCidade" defaultValue={cli?.cidade ?? ""} key={`c${cid}`} /></label>
            <label>Contato (nome / telefone)<input name="clienteContato" defaultValue={cli?.contato ?? ""} key={`t${cid}`} /></label>
          </>
        )}
        <label className="inteiro">Observações<textarea name="observacoes" rows={3} placeholder="Ex.: entregar em duas vezes, transportadora, prazo combinado…" /></label>
        {estado?.erro && <div className="aviso erro inteiro">{estado.erro}</div>}
        <div className="acoes inteiro"><Enviar desab={!validas.length || falta > 0 || (cid !== "novo" && !cli)} /></div>
      </div>
    </form>
  );
}
