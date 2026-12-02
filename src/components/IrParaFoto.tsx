"use client";
import { useRouter } from "next/navigation";
import SelectFoto, { type OpcaoFoto } from "./SelectFoto";

/** Lista suspensa com miniatura que abre o endereço da opção escolhida. */
export default function IrParaFoto({ opcoes, valor }: { opcoes: OpcaoFoto[]; valor: string }) {
  const r = useRouter();
  return <SelectFoto opcoes={opcoes} valor={valor} onChange={(v) => r.push(v, { scroll: false })} busca />;
}
