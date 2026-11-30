"use client";
import { useRef, useState } from "react";
import EscolherArquivo from "./EscolherArquivo";

/**
 * Escolhe a foto ou o PDF do comprovante. Foto é reduzida (até 1800 px) para caber; PDF vai como está (até 4 MB).
 * cameraDireta: mostra o botão grande "Tirar foto" (abre a câmera do celular na hora) + "Galeria ou PDF", com a prévia da foto.
 */
export default function ComprovanteInput({ opcional = false, cameraDireta = false }: { opcional?: boolean; cameraDireta?: boolean }) {
  const [arq, setArq] = useState(""), [nome, setNome] = useState(""), [erro, setErro] = useState("");
  const cam = useRef<HTMLInputElement>(null), gal = useRef<HTMLInputElement>(null);
  const pegar = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) escolher(f); };
  function escolher(f: File) {
    setErro(""); setArq(""); setNome("");
    if (f.type === "application/pdf") {
      if (f.size > 4 * 1024 * 1024) { setErro("PDF maior que 4 MB. Salve de novo em tamanho menor."); return; }
      const r = new FileReader();
      r.onload = () => { setArq(String(r.result)); setNome(f.name); };
      r.readAsDataURL(f);
      return;
    }
    if (!f.type.startsWith("image/")) { setErro("Use foto (JPG, PNG) ou PDF."); return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      setArq(c.toDataURL("image/jpeg", 0.85)); setNome(f.name.replace(/\.\w+$/, "") + ".jpg");
      URL.revokeObjectURL(url);
    };
    img.onerror = () => setErro("Não consegui abrir essa imagem.");
    img.src = url;
  }
  const exigir = !opcional && (
    <input className="anexo-ok" tabIndex={-1} aria-hidden="true" required value={arq ? "ok" : ""} onChange={() => {}}
      ref={(el) => el?.setCustomValidity(arq ? "" : "Tire a foto ou escolha o arquivo do recibo.")} />
  );
  if (cameraDireta) return (
    <div className="foto-direta">
      <div className="foto-direta-botoes anexo-campo">
        <button type="button" className="btn foto-camera" onClick={() => cam.current?.click()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13.5" r="3.5" /></svg>
          {arq ? "Tirar outra foto" : "Tirar foto do recibo"}
        </button>
        <button type="button" className="btn sec" onClick={() => gal.current?.click()}>Galeria ou PDF</button>
        {exigir}
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" onChange={pegar} hidden />
      <input ref={gal} type="file" accept="image/*,application/pdf" onChange={pegar} hidden />
      {arq && (arq.startsWith("data:image/")
        ? <img className="foto-previa" src={arq} alt="Prévia do recibo" />
        : <span className="anexo-nome" title={nome}>📎 {nome}</span>)}
      {erro && <span style={{ color: "var(--erro)", fontSize: ".82rem" }}>{erro}</span>}
      <input type="hidden" name="arq" value={arq} />
      <input type="hidden" name="arqNome" value={nome} />
    </div>
  );
  return (
    <>
      <span className="anexo-campo">
        <EscolherArquivo rotulo={arq ? "Trocar" : "Anexar foto ou PDF"} accept="image/*,application/pdf" onArquivo={escolher} />
        {!opcional && (
          <input className="anexo-ok" tabIndex={-1} aria-hidden="true" required value={arq ? "ok" : ""} onChange={() => {}}
            ref={(el) => el?.setCustomValidity(arq ? "" : "Escolha a foto ou o PDF do comprovante.")} />
        )}
      </span>
      {nome && <span className="anexo-nome" title={nome}>📎 {nome}</span>}
      {erro && <span style={{ color: "var(--erro)", fontSize: ".82rem" }}>{erro}</span>}
      <input type="hidden" name="arq" value={arq} />
      <input type="hidden" name="arqNome" value={nome} />
    </>
  );
}
