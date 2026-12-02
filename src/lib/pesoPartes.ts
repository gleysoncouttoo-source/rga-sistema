// Peso e gasto de material de cada parte, no mesmo formato da planilha de custos
// (Descrição · Quantidade · Peso · Peso total · Vlr. MP · Total, com subtotal por grupo: Aço, Zamac, Insumos).
// Peça = para de descer: o peso dela é a matéria-prima medida em kg que vai em 1 peça.

export type ItemPeso = {
  id: number; codigo: string | null; nome: string; tipo: string; origem: string; unidade: string;
  precoCompra: number | null; pesoUnitKg: number | null; foto?: string | null;
  componentes: { filhoId: number; quantidade: number }[];
};

export type LinhaPeso = {
  item: ItemPeso; qtd: number;
  pesoUn: number | null; // kg de 1 peça
  mp: ItemPeso | null; // matéria-prima principal da peça
  precoKg: number | null;
  gastoUn: number; // R$ de material de 1 peça
};
export type GrupoPeso = { nome: string; linhas: LinhaPeso[]; peso: number; gasto: number; metal: boolean };

/** kg de uma quantidade de matéria-prima (kg direto, ou unidades × peso de 1 unidade). */
export const kgDe = (mp: ItemPeso, q: number) => (mp.unidade === "kg" ? q : mp.pesoUnitKg ? q * mp.pesoUnitKg : null);
/** "Aço (R$ 9,63/kg)" → "Aço" */
export const familia = (mp: ItemPeso) => mp.nome.replace(/\s*\(.*\)\s*$/, "").trim() || mp.nome;

export function calculadoraPeso(itens: ItemPeso[]) {
  const mapa = new Map(itens.map((i) => [i.id, i]));
  const cacheGasto = new Map<number, number>();
  /** R$ de material de 1 unidade (desce a estrutura; sem estrutura usa o preço de compra/custo informado). */
  const gasto = (id: number, prof = 0): number => {
    const c = cacheGasto.get(id); if (c != null) return c;
    const it = mapa.get(id);
    if (!it || prof > 12) return 0;
    const v = it.componentes.length ? it.componentes.reduce((s, k) => s + k.quantidade * gasto(k.filhoId, prof + 1), 0) : it.precoCompra ?? 0;
    cacheGasto.set(id, v);
    return v;
  };
  /** Peso de 1 peça: soma da matéria-prima medida em kg que vai direto nela. */
  const pesoPeca = (id: number) => {
    const it = mapa.get(id);
    let kg: number | null = null, mp: ItemPeso | null = null, maior = -1;
    for (const k of it?.componentes ?? []) {
      const f = mapa.get(k.filhoId);
      if (!f || f.tipo !== "materia_prima") continue;
      const p = kgDe(f, k.quantidade);
      if (p == null) continue;
      kg = (kg ?? 0) + p;
      if (p > maior) { maior = p; mp = f; }
    }
    return { kg, mp };
  };

  /** Partes de 1 unidade do item, agrupadas como na planilha. */
  const partes = (raizId: number) => {
    const acum = new Map<number, LinhaPeso>();
    const ordem: number[] = [];
    const add = (f: ItemPeso, q: number) => {
      const l = acum.get(f.id);
      if (l) { l.qtd += q; return; }
      const { kg, mp } = f.tipo === "materia_prima" ? { kg: kgDe(f, 1), mp: f } : pesoPeca(f.id);
      acum.set(f.id, { item: f, qtd: q, pesoUn: kg, mp, precoKg: mp && mp.unidade === "kg" ? mp.precoCompra : mp?.precoCompra && mp.pesoUnitKg ? mp.precoCompra / mp.pesoUnitKg : null, gastoUn: gasto(f.id) });
      ordem.push(f.id);
    };
    const desce = (id: number, mult: number, prof: number) => {
      const it = mapa.get(id);
      if (!it || prof > 12) return;
      for (const k of it.componentes) {
        const f = mapa.get(k.filhoId);
        if (!f) continue;
        const q = mult * k.quantidade;
        if ((f.tipo === "conjunto" || f.tipo === "produto") && f.componentes.length) desce(f.id, q, prof + 1);
        else add(f, q);
      }
    };
    desce(raizId, 1, 0);
    const linhas = ordem.map((i) => acum.get(i)!);
    const grupos = new Map<string, GrupoPeso>();
    const grupo = (nome: string, metal: boolean) => grupos.get(nome) ?? (grupos.set(nome, { nome, linhas: [], peso: 0, gasto: 0, metal }), grupos.get(nome)!);
    for (const l of linhas) {
      const g = l.item.tipo === "insumo" ? grupo("Insumos", false)
        : l.mp ? grupo(familia(l.mp), true)
        : grupo("Outras partes (custo informado, sem peso)", false);
      g.linhas.push(l);
      g.peso += l.pesoUn != null ? l.pesoUn * l.qtd : 0;
      g.gasto += l.gastoUn * l.qtd;
    }
    const lista = [...grupos.values()].sort((a, b) => Number(b.metal) - Number(a.metal) || (a.nome === "Insumos" ? 1 : b.nome === "Insumos" ? -1 : 0));
    return { grupos: lista, peso: lista.reduce((s, g) => s + g.peso, 0), gasto: lista.reduce((s, g) => s + g.gasto, 0) };
  };

  /** Peso de metal de 1 unidade (peça: a dela; conjunto/produto: soma das partes). */
  const pesoTotal = (id: number) => {
    const it = mapa.get(id);
    if (!it) return null;
    if (it.tipo === "peca") return pesoPeca(id).kg;
    if (it.tipo === "materia_prima" || it.tipo === "insumo") return null;
    const p = partes(id).peso;
    return p > 0 ? p : null;
  };

  return { mapa, gasto, pesoPeca, partes, pesoTotal };
}
