// Lista de comprovantes de pagamento de comissão (mesma lista na tela da R.G.A e na Área do representante).
import { brl, dataDia } from "@/lib/formato";
import type { ComprovanteLista } from "@/lib/repComprovantes";
import Excluir from "@/components/Excluir";

const tamanho = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1).replace(".", ",")} MB`);

export default function Comprovantes({ lista, mostrarRep = false, excluir }: { lista: ComprovanteLista; mostrarRep?: boolean; excluir?: (f: FormData) => Promise<void> }) {
  if (!lista.length) return <p className="suave">Nenhum comprovante ainda.</p>;
  return (
    <ul className="nf-arquivos comprovantes">
      {lista.map((c) => (
        <li key={c.id}>
          <a className="comp-mini" href={`/rep/comprovante/${c.id}`} target="_blank" rel="noreferrer" aria-label="Abrir comprovante">
            {c.tipo.startsWith("image/") ? <img src={`/rep/comprovante/${c.id}`} alt="" loading="lazy" /> : <span>PDF</span>}
          </a>
          <span>
            <b>{dataDia(c.pagoEm)}{c.valor != null ? ` · ${brl(c.valor)}` : ""}{mostrarRep ? ` · ${c.representante.nome}` : ""}</b>
            <small className="suave">{c.descricao ? `${c.descricao} · ` : ""}{c.tipo === "application/pdf" ? "PDF" : "Foto"} · {tamanho(c.tamanho)}</small>
          </span>
          <a className="btn sec peq" href={`/rep/comprovante/${c.id}`} target="_blank" rel="noreferrer">Ver</a>
          <a className="btn sec peq" href={`/rep/comprovante/${c.id}?baixar=1`} download>Baixar</a>
          {excluir && <Excluir acao={excluir} campos={{ id: c.id }} pergunta={`Excluir o comprovante de ${dataDia(c.pagoEm)}${mostrarRep ? ` (${c.representante.nome})` : ""}? O representante deixa de ver.`} />}
        </li>
      ))}
    </ul>
  );
}
