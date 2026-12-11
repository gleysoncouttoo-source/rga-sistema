"use client";
import { useRef, useState } from "react";

// Catálogo virtual em PDF (todos os produtos, com os preços deste representante): baixar ou mandar pelo WhatsApp.
// O WhatsApp é em 2 toques: o 1º gera o arquivo; o 2º abre o compartilhar do aparelho
// (o celular só deixa compartilhar logo depois de um toque, e gerar leva alguns segundos).
type Estado = "livre" | "baixando" | "gerando" | "pronto" | "erro";

export default function BaixarCatalogo() {
  const [estado, setEstado] = useState<Estado>("livre");
  const [aviso, setAviso] = useState("");
  const arquivo = useRef<File | null>(null);

  const nomeArquivo = () => `catalogo-rga-${new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })}.pdf`;

  async function gerar(): Promise<File | null> {
    const r = await fetch("/rep/catalogo-pdf", { cache: "no-store" });
    if (!r.ok) throw new Error(r.status === 401 ? "Entre de novo na sua conta para gerar o catálogo." : "Não foi possível gerar o catálogo agora. Tente de novo.");
    return new File([await r.blob()], nomeArquivo(), { type: "application/pdf" });
  }

  function baixarArquivo(f: File) {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function whatsapp() {
    setAviso("");
    if (!navigator.onLine) { setEstado("erro"); setAviso("Sem internet. Para gerar o catálogo é preciso estar conectado."); return; }
    // 2º toque: o arquivo já está pronto
    if (estado === "pronto" && arquivo.current) {
      const f = arquivo.current;
      const dados = { files: [f], title: "Catálogo R.G.A", text: "Segue o catálogo de produtos da R.G.A." };
      if (navigator.canShare?.(dados)) {
        try { await navigator.share(dados); setEstado("livre"); arquivo.current = null; } catch (e) { if ((e as Error).name !== "AbortError") setAviso("Não abriu o compartilhar. Use o botão Baixar e anexe o arquivo no WhatsApp."); }
        return;
      }
      // computador: baixa o PDF e abre o WhatsApp para anexar
      baixarArquivo(f);
      window.open("https://wa.me/?text=" + encodeURIComponent("Segue o catálogo de produtos da R.G.A (arquivo em anexo)."), "_blank", "noopener");
      setAviso("O PDF foi baixado. No WhatsApp, escolha a conversa e anexe o arquivo dos downloads.");
      setEstado("livre"); arquivo.current = null;
      return;
    }
    setEstado("gerando");
    try {
      arquivo.current = await gerar();
      setEstado("pronto");
    } catch (e) {
      setEstado("erro"); setAviso((e as Error).message);
    }
  }

  const ocupado = estado === "baixando" || estado === "gerando";
  return (
    <div className="rep-baixar-cat">
      <div className="rep-baixar-botoes">
        <a
          href="/rep/catalogo-pdf"
          download
          className={"btn destaque" + (ocupado ? " desab" : "")}
          aria-disabled={ocupado}
          onClick={(e) => {
            if (ocupado) { e.preventDefault(); return; }
            if (!navigator.onLine) { e.preventDefault(); setEstado("erro"); setAviso("Sem internet. Para gerar o catálogo é preciso estar conectado."); return; }
            setAviso(""); setEstado("baixando"); setTimeout(() => setEstado((s) => (s === "baixando" ? "livre" : s)), 15000);
          }}
        >
          {estado === "baixando" ? "Gerando o PDF..." : "⬇ Baixar catálogo (PDF)"}
        </a>
        <button type="button" className={"btn btn-whats" + (estado === "pronto" ? " pronto" : "") + (ocupado ? " desab" : "")} disabled={ocupado} onClick={whatsapp}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.9 2.9 0 0 0-.9 2.2 5 5 0 0 0 1.1 2.7 11.5 11.5 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" /></svg>
          {estado === "gerando" ? "Gerando o PDF..." : estado === "pronto" ? "Enviar agora pelo WhatsApp" : "Compartilhar no WhatsApp"}
        </button>
      </div>
      <small className={estado === "erro" ? "cat-erro" : "suave"}>
        {aviso || (ocupado ? "Leva alguns segundos." : estado === "pronto" ? "Catálogo pronto. Toque de novo para escolher a conversa." : "Todos os produtos, com fotos, código e os seus preços, a data e o seu nome.")}
      </small>
    </div>
  );
}
