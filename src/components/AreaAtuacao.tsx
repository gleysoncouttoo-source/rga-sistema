"use client";
import { useEffect, useMemo, useState } from "react";
import { UFS, chave, type Area } from "@/lib/repArea";

/** Área de atuação: uma linha por estado ou cidade. Manda tudo num campo escondido (JSON). */
export default function AreaAtuacao({ nome = "areas", inicial = [], obrigatorio = false, desativado = false, titulo = "Área de atuação" }: {
  nome?: string; inicial?: Area[]; obrigatorio?: boolean; desativado?: boolean; titulo?: string;
}) {
  const [linhas, setLinhas] = useState<Area[]>(inicial.length ? inicial : [{ uf: "", cidade: "" }]);
  const [cidades, setCidades] = useState<Record<string, string[]>>({});
  const ufs = useMemo(() => [...new Set(linhas.map((l) => l.uf).filter(Boolean))], [linhas]);

  useEffect(() => {
    for (const uf of ufs) if (!cidades[uf]) {
      fetch(`/cidades/${uf}.json`).then((r) => (r.ok ? r.json() : [])).then((l: string[]) => setCidades((c) => ({ ...c, [uf]: l }))).catch(() => {});
    }
  }, [ufs, cidades]);

  const mudar = (i: number, d: Partial<Area>) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, ...d } : l)));
  // acerta a grafia da cidade pela lista do IBGE (acentos, maiúsculas)
  const acertar = (i: number) => {
    const l = linhas[i]; const lista = cidades[l.uf];
    if (!l.cidade || !lista) return;
    const certa = lista.find((c) => chave(c) === chave(l.cidade));
    if (certa && certa !== l.cidade) mudar(i, { cidade: certa });
  };
  const validas = linhas.filter((l) => l.uf);
  return (
    <div className="inteiro area-atuacao">
      <div className="area-titulo">{titulo}{obrigatorio && " *"}<small className="suave"> Escolha o estado. Deixe a cidade em branco se atende o estado todo.</small></div>
      <input type="hidden" name={nome} value={JSON.stringify(validas)} />
      {linhas.map((l, i) => (
        <div key={i} className="area-linha">
          <select aria-label="Estado" value={l.uf} disabled={desativado} required={obrigatorio && i === 0} onChange={(e) => mudar(i, { uf: e.target.value, cidade: "" })}>
            <option value="">Estado…</option>
            {UFS.map(([s, n]) => <option key={s} value={s}>{s} · {n}</option>)}
          </select>
          <input aria-label="Cidade" list={l.uf ? `cidades-${l.uf}` : undefined} value={l.cidade} disabled={desativado || !l.uf}
            placeholder={l.uf ? "Estado todo (ou escolha a cidade)" : "Escolha o estado primeiro"}
            onChange={(e) => mudar(i, { cidade: e.target.value })} onBlur={() => acertar(i)} />
          {!desativado && linhas.length > 1 && <button type="button" className="btn sec peq perigo-txt" aria-label="Tirar esta área" onClick={() => setLinhas((ls) => ls.filter((_, j) => j !== i))}>Tirar</button>}
        </div>
      ))}
      {ufs.map((uf) => <datalist key={uf} id={`cidades-${uf}`}>{(cidades[uf] ?? []).map((c) => <option key={c} value={c} />)}</datalist>)}
      {!desativado && <button type="button" className="btn sec peq" onClick={() => setLinhas((ls) => [...ls, { uf: ls[ls.length - 1]?.uf ?? "", cidade: "" }])}>+ Outra cidade ou estado</button>}
    </div>
  );
}
