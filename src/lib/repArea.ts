// Área de atuação dos representantes: lista de estados (inteiros) e cidades.
// Guardada em Representante.areas como JSON: [{ "uf": "RJ", "cidade": "" }, { "uf": "MG", "cidade": "Juiz de Fora" }]
// cidade vazia = o estado todo.

export type Area = { uf: string; cidade: string };

export const UFS: [string, string][] = [
  ["AC", "Acre"], ["AL", "Alagoas"], ["AP", "Amapá"], ["AM", "Amazonas"], ["BA", "Bahia"], ["CE", "Ceará"], ["DF", "Distrito Federal"],
  ["ES", "Espírito Santo"], ["GO", "Goiás"], ["MA", "Maranhão"], ["MT", "Mato Grosso"], ["MS", "Mato Grosso do Sul"], ["MG", "Minas Gerais"],
  ["PA", "Pará"], ["PB", "Paraíba"], ["PR", "Paraná"], ["PE", "Pernambuco"], ["PI", "Piauí"], ["RJ", "Rio de Janeiro"], ["RN", "Rio Grande do Norte"],
  ["RS", "Rio Grande do Sul"], ["RO", "Rondônia"], ["RR", "Roraima"], ["SC", "Santa Catarina"], ["SP", "São Paulo"], ["SE", "Sergipe"], ["TO", "Tocantins"],
];
const SIGLAS = new Set(UFS.map((u) => u[0]));

export const chave = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Lê o JSON guardado (ou o enviado pelo formulário) e devolve áreas válidas, sem repetidas. */
export function lerAreas(json: string | null | undefined): Area[] {
  let bruto: unknown;
  try { bruto = JSON.parse(json || "[]"); } catch { return []; }
  if (!Array.isArray(bruto)) return [];
  const vistas = new Set<string>();
  const res: Area[] = [];
  for (const a of bruto.slice(0, 200)) {
    if (!a || typeof a !== "object") continue;
    const uf = String((a as Area).uf ?? "").toUpperCase().trim();
    const cidade = String((a as Area).cidade ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!SIGLAS.has(uf)) continue;
    const k = uf + "|" + chave(cidade);
    if (vistas.has(k)) continue;
    vistas.add(k);
    res.push({ uf, cidade });
  }
  // se o estado todo está marcado, as cidades daquele estado sobram
  const todos = new Set(res.filter((a) => !a.cidade).map((a) => a.uf));
  return res.filter((a) => !a.cidade || !todos.has(a.uf)).sort((a, b) => a.uf.localeCompare(b.uf) || (a.cidade ? 1 : 0) - (b.cidade ? 1 : 0) || a.cidade.localeCompare(b.cidade));
}

export const nomeArea = (a: Area) => (a.cidade ? `${a.cidade}/${a.uf}` : `${a.uf} (estado todo)`);
export const textoAreas = (areas: Area[]) => (areas.length ? areas.map(nomeArea).join(", ") : "");

/** Onde as duas listas se cruzam, em texto ("Petrópolis/RJ", "MG (estado todo)"...). */
export function cruzamento(a: Area[], b: Area[]): string[] {
  const res = new Set<string>();
  for (const x of a) for (const y of b) {
    if (x.uf !== y.uf) continue;
    if (!x.cidade && !y.cidade) res.add(nomeArea(x));
    else if (!x.cidade) res.add(nomeArea(y));
    else if (!y.cidade) res.add(nomeArea(x));
    else if (chave(x.cidade) === chave(y.cidade)) res.add(nomeArea(x));
  }
  return [...res];
}

type RepArea = { id: number; nome: string; status: string; tipo: string; areas: string };
export type Conflito = { id: number; nome: string; status: string; onde: string[] };

/** Só conta representantes (não clientes) ativos ou pendentes. */
export const contaNaArea = (r: { status: string; tipo: string }) => r.tipo === "rep" && (r.status === "ativo" || r.status === "pendente");

/** Para cada representante, os outros que atuam na mesma área. */
export function conflitos(reps: RepArea[]): Map<number, Conflito[]> {
  const lista = reps.filter(contaNaArea).map((r) => ({ ...r, a: lerAreas(r.areas) })).filter((r) => r.a.length);
  const mapa = new Map<number, Conflito[]>();
  for (let i = 0; i < lista.length; i++) for (let j = i + 1; j < lista.length; j++) {
    const x = lista[i], y = lista[j];
    const onde = cruzamento(x.a, y.a);
    if (!onde.length) continue;
    mapa.set(x.id, [...(mapa.get(x.id) ?? []), { id: y.id, nome: y.nome, status: y.status, onde }]);
    mapa.set(y.id, [...(mapa.get(y.id) ?? []), { id: x.id, nome: x.nome, status: x.status, onde }]);
  }
  return mapa;
}

/** Quem vê o aviso de área repetida: só gestores para cima. */
export const veAvisoArea = (u: { perfil: { nome: string } }) => u.perfil.nome === "Diretor" || u.perfil.nome === "Gestor";
