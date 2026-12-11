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

export async function fotoParaPdf(url: string): Promise<Uint8Array | null> {
  if (guardadas.has(url)) return guardadas.get(url)!;
  const menor = /\/img\/produtos\/(?!600\/)/.test(url) ? url.replace("/img/produtos/", "/img/produtos/600/") : null;
  let bruto = menor ? await baixar(menor) : null;
  if (!bruto) bruto = await baixar(url);
  let jpg: Uint8Array | null = null;
  if (bruto) {
    try {
      jpg = new Uint8Array(await sharp(bruto).rotate().resize(420, 420, { fit: "inside", withoutEnlargement: true }).flatten({ background: { r: 243, g: 245, b: 247 } }).jpeg({ quality: 78, mozjpeg: true }).toBuffer());
    } catch { jpg = null; }
  }
  if (guardadas.size > 400) guardadas.clear();
  guardadas.set(url, jpg);
  return jpg;
}
