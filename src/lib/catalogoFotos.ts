// Fotos do catálogo em PDF: baixa a foto (versão de 600 px do site quando houver), reduz e converte para JPEG.
import "server-only";
import sharp from "sharp";

const guardadas = new Map<string, Uint8Array | null>(); // fica na memória enquanto a função estiver quente

async function baixar(url: string): Promise<Buffer | null> {
  if (url.startsWith("data:")) {
    const m = /^data:[^;,]+;base64,(.*)$/s.exec(url);
    return m ? Buffer.from(m[1], "base64") : null;
  }
  if (!/^https?:\/\//i.test(url)) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 8 * 1024 * 1024 ? null : b;
  } catch { return null; } finally { clearTimeout(t); }
}

export async function fotoParaPdf(url: string, tamanho: "grande" | "pequena" = "grande"): Promise<Uint8Array | null> {
  const chave = tamanho + url;
  if (guardadas.has(chave)) return guardadas.get(chave)!;
  // a pequena usa a versão de 600 px do site, quando existe; a grande, a original
  const menor = tamanho === "pequena" && /\/img\/produtos\/(?!600\/)/.test(url) ? url.replace("/img/produtos/", "/img/produtos/600/") : null;
  let bruto = menor ? await baixar(menor) : null;
  if (!bruto) bruto = await baixar(url);
  const lado = tamanho === "grande" ? 1100 : 360;
  let jpg: Uint8Array | null = null;
  if (bruto) {
    try {
      jpg = new Uint8Array(await sharp(bruto).rotate().resize(lado, lado, { fit: "inside", withoutEnlargement: true }).flatten({ background: { r: 255, g: 255, b: 255 } }).jpeg({ quality: tamanho === "grande" ? 80 : 74, mozjpeg: true }).toBuffer());
    } catch { jpg = null; }
  }
  if (guardadas.size > 400) guardadas.clear();
  guardadas.set(chave, jpg);
  return jpg;
}
