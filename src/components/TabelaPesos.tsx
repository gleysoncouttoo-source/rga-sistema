// Tabela "peso e gasto de cada parte", no formato da planilha de custos (subtotal por grupo e total de matéria-prima)
import Link from "next/link";
import { brl, num } from "@/lib/formato";
import type { GrupoPeso } from "@/lib/pesoPartes";

const kg = (v: number | null) => (v == null ? "—" : `${num(v, 3)}`);

export default function TabelaPesos({ grupos, peso, gasto, unidade = "fechadura" }: { grupos: GrupoPeso[]; peso: number; gasto: number; unidade?: string }) {
  if (!grupos.length) return <p className="suave">Nada cadastrado na estrutura.</p>;
  return (
    <>
      <table className="tab-pesos">
        <thead><tr><th>Parte</th><th className="n">Qtd</th><th className="n">Peso (kg)</th><th className="n">Peso total (kg)</th><th className="n">Vlr. MP</th><th className="n">Gasto</th></tr></thead>
        {grupos.map((g) => (
          <tbody key={g.nome}>
            <tr className="grupo"><td colSpan={6}>{g.nome}</td></tr>
            {g.linhas.map((l) => (
              <tr key={l.item.id}>
                <td><Link href={l.item.tipo === "materia_prima" || l.item.tipo === "insumo" ? `/estoque/${l.item.id}` : `/produtos/${l.item.id}`} style={{ color: "inherit" }}>{l.item.nome}</Link>{l.item.codigo && <small className="suave"> {l.item.codigo}</small>}</td>
                <td className="n">{num(l.qtd, l.qtd % 1 ? 3 : 0)}</td>
                <td className="n">{g.metal ? kg(l.pesoUn) : "—"}</td>
                <td className="n">{g.metal && l.pesoUn != null ? kg(l.pesoUn * l.qtd) : "—"}</td>
                <td className="n">{g.metal ? (l.precoKg != null ? `${brl(l.precoKg)}/kg` : "—") : brl(l.gastoUn)}</td>
                <td className="n">{brl(l.gastoUn * l.qtd)}</td>
              </tr>
            ))}
            <tr className="subtotal"><td>Subtotal {g.nome.split(" (")[0].toLowerCase()}</td><td></td><td></td><td className="n">{g.metal ? kg(g.peso) : ""}</td><td></td><td className="n">{brl(g.gasto)}</td></tr>
          </tbody>
        ))}
        <tbody>
          <tr className="total"><td>Total de matéria-prima em 1 {unidade}</td><td></td><td></td><td className="n">{peso > 0 ? `${kg(peso)} kg` : ""}</td><td></td><td className="n">{brl(gasto)}</td></tr>
        </tbody>
      </table>
      <p className="suave" style={{ marginBottom: 0 }}>Gasto = quantidade × peso × preço do kg da matéria-prima (insumos: quantidade × preço). O preço do kg é o último pago (atualiza sozinho ao receber uma compra ou mudar o preço em Matéria-prima).</p>
    </>
  );
}
