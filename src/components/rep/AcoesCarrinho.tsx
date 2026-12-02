"use client";
import { useEffect } from "react";
import { salvarCarrinho, type ItemCarrinho } from "./carrinho";

export function LimparCarrinho() {
  useEffect(() => { salvarCarrinho([]); }, []);
  return null;
}

export function RepetirPedido({ itens }: { itens: ItemCarrinho[] }) {
  return (
    <button type="button" className="btn destaque" onClick={() => { salvarCarrinho(itens); location.href = "/rep/pedido"; }}>
      Repetir este pedido
    </button>
  );
}
