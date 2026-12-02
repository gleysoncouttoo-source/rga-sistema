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
  const ativo = (h: string) => (h === "/rep" ? p === "/rep" : p === h || p.startsWith(h + "/"));
  return (
    <nav className="rep-nav" aria-label="Área do representante">
      {LINKS.map(([h, t]) => (
        <Link key={h} href={h} className={ativo(h) ? "ativo" : ""}>
          {t}{h === "/rep/pedido" && n > 0 && <span className="rep-badge">{n}</span>}
        </Link>
      ))}
      <span className="rep-ola">Olá, {nome}</span>
    </nav>
  );
}
