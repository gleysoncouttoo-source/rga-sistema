"use client";
import { useEffect, useState } from "react";

type EventoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Janela = { __rgaInstalar?: EventoInstalar };

/** Convite para instalar o app do representante (abre direto no catálogo e funciona sem internet).
 *  No Catálogo dá para fechar; em Minha conta fica sempre (fixo). Some quando já está aberto pelo app. */
export default function InstalarRep({ fixo = false }: { fixo?: boolean }) {
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [sistema, setSistema] = useState<"android" | "iphone" | "outro">("outro");
  const [noApp, setNoApp] = useState<boolean | null>(null);
  const [fechado, setFechado] = useState(false);
  const [ajuda, setAjuda] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    setSistema(/android/i.test(ua) ? "android" : /iphone|ipad|ipod/i.test(ua) ? "iphone" : "outro");
    setNoApp(window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    try { if (!fixo) setFechado(localStorage.getItem("rga-rep-instalar-fechado") === "1"); } catch {}
    const ja = (window as unknown as Janela).__rgaInstalar;
    if (ja) setEvento(ja);
    const pegar = (e: Event) => { e.preventDefault(); (window as unknown as Janela).__rgaInstalar = e as EventoInstalar; setEvento(e as EventoInstalar); };
    const pronto = () => { setNoApp(true); setEvento(null); };
    window.addEventListener("beforeinstallprompt", pegar);
    window.addEventListener("appinstalled", pronto);
    return () => { window.removeEventListener("beforeinstallprompt", pegar); window.removeEventListener("appinstalled", pronto); };
  }, [fixo]);

  if (noApp === null) return null;
  if (noApp) return fixo ? <p className="rep-instalar-ok">✓ Você está usando o app instalado. O catálogo, os preços e os pedidos abertos ficam guardados para usar sem internet.</p> : null;
  if (fechado) return null;

  async function instalar() {
    if (evento) {
      await evento.prompt();
      const { outcome } = await evento.userChoice;
      (window as unknown as Janela).__rgaInstalar = undefined;
      setEvento(null);
      if (outcome === "accepted") setNoApp(true);
      return;
    }
    setAjuda((a) => !a);
  }
  function fechar() {
    setFechado(true);
    try { localStorage.setItem("rga-rep-instalar-fechado", "1"); } catch {}
  }

  return (
    <>
      <div className="rep-instalar" role="region" aria-label="Instalar o app do representante">
        <img src="/app/icone-192.png" alt="" />
        <div className="rep-instalar-txt">
          <b>Instale o app do representante</b>
          <span>Abre direto no catálogo e funciona sem internet: catálogo, preços e pedidos ficam guardados no celular.</span>
        </div>
        <button type="button" className="btn destaque" onClick={instalar}>📲 Instalar app</button>
        {!fixo && <button type="button" className="rep-instalar-x" onClick={fechar} aria-label="Agora não">×</button>}
      </div>
      {ajuda && (
        <div className="rep-instalar-ajuda">
          {sistema === "iphone" ? (
            <>No <b>Safari</b>, toque em <b>Compartilhar</b> (quadrado com seta para cima) e depois em <b>Adicionar à Tela de Início</b>.</>
          ) : sistema === "android" ? (
            <>No <b>Chrome</b>, toque nos <b>três pontinhos ⋮</b> no alto da tela e depois em <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>). No Samsung Internet: menu <b>≡</b> → <b>Adicionar página a</b> → <b>Tela inicial</b>.</>
          ) : (
            <>No <b>Chrome</b> ou <b>Edge</b> do computador, clique no ícone de instalar no fim da barra de endereço (monitor com seta) ou no menu <b>⋮</b> → <b>Instalar</b>.</>
          )}
        </div>
      )}
    </>
  );
}
