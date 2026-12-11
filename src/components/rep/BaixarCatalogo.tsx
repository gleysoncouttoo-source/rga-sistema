"use client";
import { useState } from "react";

/** Baixa o catálogo virtual em PDF (todos os produtos, com os preços deste representante). */
export default function BaixarCatalogo() {
  const [gerando, setGerando] = useState(false);
  return (
    <div className="rep-baixar-cat">
      <a
        href="/rep/catalogo-pdf"
        download
        className={"btn destaque" + (gerando ? " desab" : "")}
        aria-disabled={gerando}
        onClick={(e) => {
          if (gerando) { e.preventDefault(); return; }
          if (!navigator.onLine) { e.preventDefault(); alert("Sem internet. Para gerar o catálogo é preciso estar conectado."); return; }
          setGerando(true); setTimeout(() => setGerando(false), 15000);
        }}
      >
        {gerando ? "Gerando o catálogo..." : "⬇ Baixar catálogo (PDF)"}
      </a>
      <small className="suave">{gerando ? "Leva alguns segundos. O arquivo aparece nos downloads do aparelho." : "Todos os produtos, com foto, código e os seus preços, a data e o seu nome."}</small>
    </div>
  );
}
