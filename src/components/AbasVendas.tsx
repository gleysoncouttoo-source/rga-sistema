type Aba = "pedidos" | "metricas" | "anuncios" | "shopee" | "oferta-relampago" | "precos-site";
const ABAS: [Aba, string, string][] = [
  ["shopee", "Shopee", "/vendas/shopee"],
  ["oferta-relampago", "Oferta relâmpago", "/vendas/oferta-relampago"],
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
