"use client";
import { useEffect } from "react";

/** Na tela de entrar ninguém está logado: apaga as telas do representante guardadas no aparelho. */
export default function LimparGuardado() {
  useEffect(() => {
    try {
      navigator.serviceWorker?.getRegistration().then((r) => r?.active?.postMessage({ tipo: "rep-sair" })).catch(() => {});
      sessionStorage.removeItem("rga-rep-aquecido");
    } catch {}
  }, []);
  return null;
}
