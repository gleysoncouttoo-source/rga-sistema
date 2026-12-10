type Aba = "pedidos" | "metricas" | "anuncios" | "shopee" | "precos-site";
const ABAS: [Aba, string, string][] = [
  ["shopee", "Shopee", "/vendas/shopee"],
  ["pedidos", "Pedidos de venda", "/vendas"],
  ["metricas", "Métricas e recordes", "/vendas/metricas"],
  ["anuncios", "Lucro por anúncio", "/vendas/anuncios"],
  ["precos-site", "Preços do site", "/vendas/precos-site"],
];
export default function AbasVendas({ ativo }: { ativo: Aba }) {
  return (
    <div className="abas">
      {ABAS.map(([k, nome, href]) => <a key={k} href={href} className={k === ativo ? "ativo" : ""}>{nome}</a>)}
    </div>
  );
}
