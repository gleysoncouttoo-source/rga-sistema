// Pedido em montagem: fica no aparelho (como no site antigo) até o representante enviar.
export type ItemCarrinho = { p: string; k: string; q: number };
const CHAVE = "rga-rep-carrinho";

export function lerCarrinho(): ItemCarrinho[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || "[]");
    return Array.isArray(v) ? v.filter((i) => i && typeof i.p === "string" && Number.isInteger(i.q) && i.q >= 0) : [];
  } catch { return []; }
}
export function salvarCarrinho(l: ItemCarrinho[]) {
  try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch { /* sem espaço */ }
  window.dispatchEvent(new Event("rga-carrinho"));
}
export function adicionar(p: string, k: string, q: number) {
  const l = lerCarrinho();
  const f = l.find((i) => i.p === p && i.k === k);
  if (f) f.q += q; else l.push({ p, k, q });
  salvarCarrinho(l);
}
