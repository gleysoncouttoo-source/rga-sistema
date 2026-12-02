import type { Metadata } from "next";
import { repAtual } from "@/lib/repAuth";
import RepNav from "@/components/rep/RepNav";

export const metadata: Metadata = {
  title: "Área do representante | R.G.A",
  description: "Catálogo, preços, pedidos e comissões dos representantes R.G.A",
  manifest: "/rep/manifest.webmanifest",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "R.G.A Rep", statusBarStyle: "black" },
};

export default async function RepLayout({ children }: { children: React.ReactNode }) {
  const r = await repAtual();
  return (
    <div className="rep-app">
      <header className="rep-topo">
        <a href={r ? "/rep" : "/rep/entrar"} className="rep-marca" aria-label="Área do representante">
          <img src="/marca/logo-claro.png" alt="R.G.A" />
          <span>Área do<br />representante</span>
        </a>
        {r && <RepNav nome={r.nome.split(" ")[0]} />}
      </header>
      <main className="rep-conteudo">{children}</main>
    </div>
  );
}
