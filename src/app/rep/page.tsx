import { exigirRep } from "@/lib/repAuth";
import { catalogoDoRep, lerAjustes } from "@/lib/rep";
import RepCatalogo from "@/components/rep/RepCatalogo";
import BaixarCatalogo from "@/components/rep/BaixarCatalogo";
import InstalarRep from "@/components/rep/InstalarRep";

export const dynamic = "force-dynamic";

export default async function CatalogoRep() {
  const r = await exigirRep();
  const [cat, aj] = await Promise.all([catalogoDoRep(r), lerAjustes()]);
  return (
    <>
      <h1>Catálogo</h1>
      {r.descontoPct ? <p className="suave">Preços já com a sua condição especial ({r.descontoPct > 0 ? `${r.descontoPct}% de desconto` : `${-r.descontoPct}% de acréscimo`}).</p> : null}
      <InstalarRep />
      <BaixarCatalogo />
      <RepCatalogo produtos={cat} minimoTotal={r.minimoTotal ?? aj.minimoTotal} />
    </>
  );
}
