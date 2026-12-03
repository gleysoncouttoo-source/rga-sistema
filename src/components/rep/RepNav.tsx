"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { lerCarrinho } from "./carrinho";

const LINKS: [string, string][] = [
  ["/rep", "Catálogo"],
  ["/rep/pedido", "Pedido"],
  ["/rep/pedidos", "Meus pedidos"],
  ["/rep/clientes", "Clientes"],
  ["/rep/comissoes", "Comissões"],
  ["/rep/conta", "Conta"],
];

export default function RepNav({ nome }: { nome: string }) {
  const p = usePathname();
  const [n, setN] = useState(0);
  useEffect(() => {
    const at = () => setN(lerCarrinho().length);
    at();
    window.addEventListener("rga-carrinho", at);
    window.addEventListener("storage", at);
    return () => { window.removeEventListener("rga-carrinho", at); window.removeEventListener("storage", at); };
  }, []);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const at = () => setOffline(!navigator.onLine);
    at();
    window.addEventListener("online", at); window.addEventListener("offline", at);
    // guarda as telas principais no aparelho para abrir sem internet (no máximo a cada 20 minutos)
    try {
      const ult = Number(sessionStorage.getItem("rga-rep-aquecido") || 0);
      if (navigator.onLine && Date.now() - ult > 20 * 60_000 && "serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then((reg) => {
          reg.active?.postMessage({ tipo: "rep-aquecer" });
          sessionStorage.setItem("rga-rep-aquecido", String(Date.now()));
        }).catch(() => {});
      }
    } catch {}
    return () => { window.removeEventListener("online", at); window.removeEventListener("offline", at); };
  }, []);
  const ativo = (h: string) => (h === "/rep" ? p === "/rep" : p === h || p.startsWith(h + "/"));
  return (
    <nav className="rep-nav" aria-label="Área do representante">
      {LINKS.map(([h, t]) => (
        <Link key={h} href={h} className={ativo(h) ? "ativo" : ""}>
          {t}{h === "/rep/pedido" && n > 0 && <span className="rep-badge">{n}</span>}
        </Link>
      ))}
      <span className="rep-ola">Olá, {nome}</span>
      {offline && <div className="aviso" role="status" style={{ position: "fixed", left: 12, right: 12, top: 64, zIndex: 50, whiteSpace: "normal", background: "#FFF6E0", color: "#5A4300", border: "1px solid #F2C14E" }}>Sem internet: você está vendo o que ficou guardado no aparelho. Preços e pedidos atualizam quando a conexão voltar.</div>}
    </nav>
  );
}
