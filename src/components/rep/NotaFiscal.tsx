// Arquivos da nota fiscal de um pedido de representante (mesma lista na tela da R.G.A e na Área do representante).
import Copiar from "@/components/Copiar";
import { dataHora } from "@/lib/formato";
import { formatarChave, type NotaLista } from "@/lib/repNotas";

const tamanho = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1).replace(".", ",")} MB`);

export default function NotaFiscal({ notas, excluir, pedidoId }: { notas: NotaLista; excluir?: (form: FormData) => Promise<void>; pedidoId?: number }) {
  const numeros = [...new Set(notas.map((n) => n.numero).filter(Boolean))];
  const chaves = [...new Set(notas.map((n) => n.chave).filter(Boolean))];
  return (
    <div className="nf-bloco">
      <h2 style={{ marginTop: 0 }}>Nota fiscal{numeros.length ? ` nº ${numeros.join(", ")}` : ""}</h2>
      {chaves.map((c) => (
        <div key={c} className="nf-chave">
          <span><small className="suave">Chave de acesso</small><b>{formatarChave(c)}</b></span>
          <Copiar texto={c} rotulo="Copiar chave" />
        </div>
      ))}
      <ul className="nf-arquivos">
        {notas.map((n) => (
          <li key={n.id}>
            <span><b>{n.tipo === "pdf" ? "DANFE (PDF)" : "XML da nota"}</b><small className="suave">{n.nome} · {tamanho(n.tamanho)} · {dataHora(n.criadoEm)}</small></span>
            <a className="btn sec peq" href={`/rep/nota/${n.id}`} download>Baixar</a>
            {excluir && (
              <form action={excluir}>
                <input type="hidden" name="id" value={pedidoId} />
                <input type="hidden" name="notaId" value={n.id} />
                <button className="btn sec peq" aria-label={`Excluir ${n.nome}`} title="Excluir este arquivo">Excluir</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
