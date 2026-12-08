export const MODULOS = [
  { id: "painel", nome: "Painel", href: "/" },
  { id: "produtos", nome: "Produtos e processos", href: "/produtos" },
  { id: "funcionarios", nome: "Colaboradores", href: "/funcionarios" },
  { id: "vendas", nome: "Vendas", href: "/vendas" },
  { id: "representantes", nome: "Representantes", href: "/representantes" },
  { id: "estoque", nome: "Estoque", href: "/estoque" },
  { id: "producao", nome: "Produção", href: "/producao" },
  { id: "compras", nome: "Compras", href: "/compras" },
  { id: "financeiro", nome: "Financeiro", href: "/financeiro" },
  { id: "custos", nome: "Custos", href: "/custos" },
  { id: "usuarios", nome: "Usuários e perfis", href: "/usuarios" },
  { id: "historico", nome: "Histórico de alterações", href: "/historico" },
] as const;

// Abas do menu. Cada login pode esconder as que não usa (Minha conta → Abas do menu); o perfil continua mandando no acesso.
export const ABAS = [
  { id: "painel", nome: "Painel", href: "/", modulo: "painel" },
  { id: "produtos", nome: "Produtos", href: "/produtos", modulo: "produtos" },
  { id: "materia-prima", nome: "Matéria-prima", href: "/materia-prima", modulo: "estoque" },
  { id: "producao", nome: "Produção", href: "/producao", modulo: "producao" },
  { id: "estoque-parcial", nome: "Estoque parcial", href: "/estoque-parcial", modulo: "producao" },
  { id: "estoque", nome: "Estoque final", href: "/estoque", modulo: "estoque" },
  { id: "vendas", nome: "Vendas", href: "/vendas", modulo: "vendas" },
  { id: "rep-pedidos", nome: "Pedidos", href: "/representantes", modulo: "representantes" },
  { id: "rep-lista", nome: "Representantes", href: "/representantes/lista", modulo: "representantes" },
  { id: "rep-notas", nome: "Notas fiscais", href: "/representantes/notas", modulo: "representantes" },
  { id: "rep-comissoes", nome: "Comissões", href: "/representantes/comissoes", modulo: "representantes" },
  { id: "rep-clientes", nome: "Clientes", href: "/representantes/clientes", modulo: "representantes" },
  { id: "rep-catalogo", nome: "Catálogo e preços", href: "/representantes/catalogo", modulo: "representantes" },
  { id: "rep-relatorios", nome: "Relatórios", href: "/representantes/relatorios", modulo: "representantes" },
  { id: "compras", nome: "Compras", href: "/compras", modulo: "compras" },
  { id: "sambot", nome: "Sambot", href: "/sambot", modulo: "compras" },
  { id: "financeiro", nome: "Financeiro", href: "/financeiro", modulo: "financeiro" },
  { id: "custos", nome: "Custos", href: "/custos", modulo: "custos" },
  { id: "despesas-custo", nome: "Contas no custo", href: "/custos/despesas", modulo: "custos" },
  { id: "lucros", nome: "Lucros", href: "/lucros", modulo: "custos" },
  { id: "funcionarios", nome: "Colaboradores", href: "/funcionarios", modulo: "funcionarios" },
  { id: "ponto", nome: "Cartão de ponto", href: "/funcionarios/ponto", modulo: "funcionarios" },
  { id: "folha", nome: "Folha do mês", href: "/funcionarios/folha", modulo: "funcionarios" },
  { id: "recibos", nome: "Recibos de pagamento", href: "/funcionarios/recibos", modulo: "funcionarios" },
  { id: "historico", nome: "Histórico", href: "/historico", modulo: "historico" },
  { id: "usuarios", nome: "Usuários e perfis", href: "/usuarios", modulo: "usuarios" },
  { id: "apontar", nome: "Apontar produção", href: "/apontar", modulo: null },
] as const;

/** Menu lateral enxuto: cada item junta abas; as abas de dentro aparecem no alto da tela. */
export const GRUPOS_MENU: { nome: string; abas: string[] }[] = [
  { nome: "Painel", abas: ["painel"] },
  { nome: "Produtos", abas: ["produtos"] },
  { nome: "Produção", abas: ["producao", "apontar"] },
  { nome: "Estoque", abas: ["materia-prima", "estoque-parcial", "estoque"] },
  { nome: "Vendas", abas: ["vendas"] },
  { nome: "Representantes", abas: ["rep-pedidos", "rep-lista", "rep-notas", "rep-comissoes", "rep-clientes", "rep-catalogo", "rep-relatorios"] },
  { nome: "Compras", abas: ["compras"] },
  { nome: "Sambot", abas: ["sambot"] },
  { nome: "Financeiro", abas: ["financeiro", "custos", "despesas-custo", "lucros"] },
  { nome: "Colaboradores", abas: ["funcionarios", "ponto", "folha", "recibos"] },
  { nome: "Histórico", abas: ["historico"] },
  { nome: "Usuários e perfis", abas: ["usuarios"] },
];

export type ItemMenu = { nome: string; abas: { href: string; nome: string }[] };

/** Monta o menu a partir das abas que o login vê; grupo sem nenhuma aba some. */
export function menuDoUsuario(visiveis: { id: string; href: string; nome: string }[]): ItemMenu[] {
  const porId = new Map(visiveis.map((a) => [a.id, a]));
  const usadas = new Set(GRUPOS_MENU.flatMap((g) => g.abas));
  const grupos = GRUPOS_MENU.map((g) => ({ nome: g.nome, abas: g.abas.map((id) => porId.get(id)).filter((a) => !!a).map((a) => ({ href: a!.href, nome: a!.nome })) }));
  const soltas = visiveis.filter((a) => !usadas.has(a.id)).map((a) => ({ nome: a.nome, abas: [{ href: a.href, nome: a.nome }] }));
  return [...grupos, ...soltas].filter((g) => g.abas.length > 0);
}

export function lerAbasOcultas(json: string | null | undefined): string[] {
  try { const v = JSON.parse(json || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

/** Abas liberadas pelo diretor. null = todas as que o perfil permite. */
export function lerAbasLiberadas(json: string | null | undefined): string[] | null {
  if (!json) return null;
  try { const v = JSON.parse(json); return Array.isArray(v) ? v.map(String) : null; } catch { return null; }
}

export function abaLiberada(liberadas: string[] | null, abaId: string) {
  return liberadas == null || liberadas.includes(abaId);
}

/** Tira do perfil os módulos que não têm nenhuma aba liberada para este login. */
export function limitarPermissoes(p: Permissoes, liberadas: string[] | null): Permissoes {
  if (liberadas == null) return p;
  const modulos = new Set<string>(ABAS.filter((a) => a.modulo && liberadas.includes(a.id)).map((a) => a.modulo as string));
  return Object.fromEntries(Object.entries(p).filter(([m]) => modulos.has(m)));
}

/** A aba a que um endereço pertence (ex.: /vendas/shopee/3 → vendas). */
export function abaDoCaminho(caminho: string) {
  let melhor: (typeof ABAS)[number] | null = null;
  for (const a of ABAS) {
    const casa = a.href === "/" ? caminho === "/" : caminho === a.href || caminho.startsWith(a.href + "/");
    if (casa && (!melhor || a.href.length > melhor.href.length)) melhor = a;
  }
  return melhor;
}

/** Abas que o login pode ver (pelo perfil e pelo que o diretor liberou), marcando as que ele escondeu. */
export function abasDoUsuario(p: Permissoes, ocultasJson: string | null | undefined, liberadas: string[] | null = null) {
  const ocultas = lerAbasOcultas(ocultasJson);
  return ABAS.filter((a) => abaLiberada(liberadas, a.id) && (a.modulo == null || pode(p, a.modulo as Modulo))).map((a) => ({ ...a, oculta: ocultas.includes(a.id) }));
}

// Módulos previstos no plano, ainda não construídos
export const MODULOS_FUTUROS = ["Ferramentaria", "WhatsApp"];

export const ACOES = [
  { id: "ver", nome: "Ver" },
  { id: "criar", nome: "Criar" },
  { id: "editar", nome: "Editar" },
  { id: "excluir", nome: "Excluir" },
  { id: "aprovar", nome: "Aprovar" },
  { id: "exportar", nome: "Exportar" },
  { id: "ver_salario", nome: "Ver salários" },
] as const;

export type Modulo = (typeof MODULOS)[number]["id"];
export type Acao = (typeof ACOES)[number]["id"];
export type Permissoes = Partial<Record<string, string[]>>;

export function lerPermissoes(json: string): Permissoes {
  try {
    return JSON.parse(json) as Permissoes;
  } catch {
    return {};
  }
}

export function pode(p: Permissoes, modulo: Modulo, acao: Acao = "ver") {
  return !!p[modulo]?.includes(acao);
}
