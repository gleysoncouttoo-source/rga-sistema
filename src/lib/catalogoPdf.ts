// Catálogo virtual em PDF da Área do representante: todos os produtos que o representante vê,
// com foto, nome, código, os 3 preços já com a condição dele, prazo e mínimo; data e nome de quem gerou.
// Sem banco aqui: quem chama passa os produtos e a função que carrega cada foto (JPEG ou PNG).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

type Precos = { atacado_avista: number; cartao: number; parcelado_atacado: number };
export type ProdutoPdf = {
  id: string; nome: string; categoria: string; uso?: string | null; codigo: string | null; fotos: string[];
  linhas: { variacao: string; codigo: string; precos: Precos | null; prazo: string; minimo: number | null; foto: string | null }[];
};
export type DadosCatalogo = {
  produtos: ProdutoPdf[];
  repNome: string;
  geradoEm: Date;
  minimoTotal?: number | null;
  logo?: Uint8Array | null; // PNG claro (para fundo escuro)
  carregarFoto: (url: string) => Promise<Uint8Array | null>; // devolve JPEG ou PNG, ou null
};

// seções na ordem do catálogo: fechaduras separadas pelo uso, depois maçanetas e acessórios
const SECOES: [string, string][] = [
  ["fechaduras|sobrepor", "Fechaduras de sobrepor"], ["fechaduras|externa", "Fechaduras externas"], ["fechaduras|quarto", "Fechaduras internas (quarto)"],
  ["fechaduras|banheiro", "Fechaduras de banheiro"], ["fechaduras|", "Fechaduras"], ["macanetas|", "Maçanetas"], ["acessorios|", "Acessórios"],
];
const secaoDe = (p: { categoria: string; uso?: string | null }) => {
  const k = `${p.categoria}|${p.uso ?? ""}`;
  return SECOES.some((s) => s[0] === k) ? k : SECOES.some((s) => s[0] === `${p.categoria}|`) ? `${p.categoria}|` : p.categoria;
};
const ESCURO = rgb(0x18 / 255, 0x1a / 255, 0x1d / 255);
const SUAVE = rgb(0x58 / 255, 0x5e / 255, 0x66 / 255);
const BORDA = rgb(0xe2 / 255, 0xe4 / 255, 0xe7 / 255);
const FUNDO_FOTO = rgb(0xf3 / 255, 0xf5 / 255, 0xf7 / 255);
const ACENTO = rgb(0xf5 / 255, 0xa6 / 255, 0x23 / 255);
const CINZA_CLARO = rgb(0xa9 / 255, 0xaf / 255, 0xb6 / 255);

const W = 595.28, H = 841.89, M = 30, GAP = 10, COLS = 3;
const CW = (W - 2 * M - (COLS - 1) * GAP) / COLS;
const FOTO_H = 108, CARD_H = 236;
const TOPO_1 = 96, TOPO_N = 34, RODAPE = 40;

/** Helvetica do PDF só tem o alfabeto latino (WinAnsi): troca o que não cabe. */
export function textoPdf(s: string) {
  return s
    .replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/…/g, "...").replace(/→/g, "->").replace(/[  ]/g, " ")
    .replace(/[^\x20-\x7e¡-ÿ]/g, "");
}
export const reais = (v: number) => "R$ " + v.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
function dataBr(d: Date) {
  const f = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
  const g = (t: string) => f.find((x) => x.type === t)?.value ?? "";
  return { dia: `${g("day")}/${g("month")}/${g("year")}`, hora: `${g("hour")}:${g("minute")}` };
}

function quebrar(t: string, font: PDFFont, size: number, largura: number, maxLinhas: number) {
  const palavras = textoPdf(t).split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = "";
  for (const p of palavras) {
    const teste = atual ? `${atual} ${p}` : p;
    if (font.widthOfTextAtSize(teste, size) <= largura) { atual = teste; continue; }
    if (atual) linhas.push(atual);
    atual = p;
    if (linhas.length === maxLinhas) break;
  }
  if (linhas.length < maxLinhas && atual) linhas.push(atual);
  if (linhas.length > maxLinhas) linhas.length = maxLinhas;
  const usadas = linhas.join(" ").split(/\s+/).length;
  if (usadas < palavras.length && linhas.length) {
    let u = linhas[linhas.length - 1];
    while (u && font.widthOfTextAtSize(u + "...", size) > largura) u = u.slice(0, -1);
    linhas[linhas.length - 1] = u.trimEnd() + "...";
  }
  return linhas;
}

type Cartao = { nome: string; codigo: string; precos: Precos | null; prazo: string; minimo: number | null; foto: string | null };

export async function gerarCatalogoPdf(d: DadosCatalogo): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const { dia, hora } = dataBr(d.geradoEm);
  const rep = textoPdf(d.repNome.trim()) || "Representante";
  pdf.setTitle(`Catálogo R.G.A - ${dia} - ${rep}`);
  pdf.setAuthor("R.G.A Indústria e Ferramentaria de Precisão");
  pdf.setSubject(`Gerado em ${dia} às ${hora} por ${rep}`);
  pdf.setCreator("Sistema R.G.A");
  pdf.setCreationDate(d.geradoEm);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const neg = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = d.logo ? await pdf.embedPng(d.logo).catch(() => null) : null;

  // um cartão por opção vendável, agrupado por categoria na ordem do catálogo
  const grupos: { titulo: string; cartoes: Cartao[] }[] = [];
  const ordem = [...SECOES.map((c) => c[0]), ...new Set(d.produtos.map(secaoDe).filter((c) => !SECOES.some((x) => x[0] === c)))];
  for (const sec of ordem) {
    const cartoes: Cartao[] = [];
    for (const p of d.produtos.filter((x) => secaoDe(x) === sec)) {
      for (const l of p.linhas) {
        cartoes.push({
          nome: l.variacao ? `${p.nome} - ${l.variacao}` : p.nome,
          codigo: l.codigo || p.codigo || "",
          precos: l.precos, prazo: l.prazo, minimo: l.minimo,
          foto: l.foto || p.fotos[0] || null,
        });
      }
    }
    if (cartoes.length) grupos.push({ titulo: SECOES.find((c) => c[0] === sec)?.[1] ?? sec.replace(/\|$/, ""), cartoes });
  }
  const total = grupos.reduce((s, g) => s + g.cartoes.length, 0);

  // fotos: carrega todas antes (em paralelo, poucas por vez)
  const urls = [...new Set(grupos.flatMap((g) => g.cartoes.map((c) => c.foto)).filter((u): u is string => !!u))];
  const fotos = new Map<string, PDFImage | null>();
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < urls.length) {
      const u = urls[i++];
      const b = await d.carregarFoto(u).catch(() => null);
      let img: PDFImage | null = null;
      if (b && b.length > 4) {
        const png = b[0] === 0x89 && b[1] === 0x50;
        img = await (png ? pdf.embedPng(b) : pdf.embedJpg(b)).catch(() => null);
      }
      fotos.set(u, img);
    }
  }));

  const paginas: PDFPage[] = [];
  let pg!: PDFPage;
  let y = 0;
  const novaPagina = () => {
    pg = pdf.addPage([W, H]);
    paginas.push(pg);
    if (paginas.length === 1) {
      pg.drawRectangle({ x: 0, y: H - TOPO_1 + 8, width: W, height: TOPO_1 - 8, color: ESCURO });
      pg.drawRectangle({ x: 0, y: H - TOPO_1 + 8, width: W, height: 3, color: ACENTO });
      let tx = M;
      if (logo) {
        const lh = 46, lw = (logo.width / logo.height) * lh;
        pg.drawImage(logo, { x: M, y: H - 22 - lh, width: lw, height: lh });
        tx = M + lw + 16;
      }
      pg.drawText("Catálogo de produtos", { x: tx, y: H - 44, size: 19, font: neg, color: rgb(1, 1, 1) });
      pg.drawText(textoPdf(`Gerado em ${dia} às ${hora}  |  Representante: ${rep}`), { x: tx, y: H - 62, size: 9.5, font: reg, color: CINZA_CLARO });
      const extra = [`${total} produtos`, d.minimoTotal ? `Pedido mínimo: ${d.minimoTotal} peças no total` : ""].filter(Boolean).join("  |  ");
      pg.drawText(textoPdf(extra), { x: tx, y: H - 76, size: 8.5, font: reg, color: CINZA_CLARO });
      y = H - TOPO_1 - 8;
    } else {
      pg.drawText("R.G.A  |  Catálogo de produtos", { x: M, y: H - 22, size: 8.5, font: neg, color: ESCURO });
      const t = textoPdf(`${dia} ${hora}  |  ${rep}`);
      pg.drawText(t, { x: W - M - reg.widthOfTextAtSize(t, 8.5), y: H - 22, size: 8.5, font: reg, color: SUAVE });
      pg.drawLine({ start: { x: M, y: H - 28 }, end: { x: W - M, y: H - 28 }, thickness: 0.6, color: BORDA });
      y = H - TOPO_N - 6;
    }
  };

  const desenharCartao = (c: Cartao, x: number, topo: number) => {
    const base = topo - CARD_H;
    pg.drawRectangle({ x, y: base, width: CW, height: CARD_H, borderColor: BORDA, borderWidth: 0.8, color: rgb(1, 1, 1) });
    // foto
    pg.drawRectangle({ x: x + 0.8, y: topo - FOTO_H, width: CW - 1.6, height: FOTO_H - 0.8, color: FUNDO_FOTO });
    const img = c.foto ? fotos.get(c.foto) : null;
    if (img) {
      const esc = Math.min((CW - 12) / img.width, (FOTO_H - 10) / img.height);
      const w = img.width * esc, h = img.height * esc;
      pg.drawImage(img, { x: x + (CW - w) / 2, y: topo - FOTO_H + (FOTO_H - h) / 2, width: w, height: h });
    } else {
      const t = "sem foto";
      pg.drawText(t, { x: x + (CW - reg.widthOfTextAtSize(t, 8)) / 2, y: topo - FOTO_H / 2 - 3, size: 8, font: reg, color: CINZA_CLARO });
    }
    // nome e código
    let ty = topo - FOTO_H - 14;
    for (const l of quebrar(c.nome, neg, 8.4, CW - 14, 3)) { pg.drawText(l, { x: x + 7, y: ty, size: 8.4, font: neg, color: ESCURO }); ty -= 10.2; }
    if (c.codigo) { pg.drawText(textoPdf(`Cód.: ${c.codigo}`), { x: x + 7, y: ty - 1, size: 7.5, font: reg, color: SUAVE }); }
    // preços (parte de baixo, fixa)
    let py = base + 62;
    pg.drawLine({ start: { x: x + 7, y: py + 11 }, end: { x: x + CW - 7, y: py + 11 }, thickness: 0.6, color: BORDA });
    if (c.precos) {
      const linhas: [string, number, boolean][] = [["Atacado à vista", c.precos.atacado_avista, true], ["Cartão de crédito", c.precos.cartao, false], ["Parcelado atacado", c.precos.parcelado_atacado, false]];
      for (const [rot, v, forte] of linhas) {
        pg.drawText(rot, { x: x + 7, y: py, size: 7.8, font: reg, color: SUAVE });
        const t = reais(v), f = forte ? neg : reg, s = forte ? 10 : 8.6;
        pg.drawText(t, { x: x + CW - 7 - f.widthOfTextAtSize(t, s), y: py, size: s, font: f, color: ESCURO });
        py -= 13;
      }
    } else {
      pg.drawText("Preço sob consulta", { x: x + 7, y: py - 13, size: 9, font: neg, color: SUAVE });
      py -= 39;
    }
    const info = [c.prazo ? `Prazo: ${c.prazo}` : "", c.minimo ? `Mínimo: ${c.minimo} un.` : ""].filter(Boolean).join("  |  ");
    if (info) for (const l of quebrar(info, reg, 7.2, CW - 14, 1)) pg.drawText(l, { x: x + 7, y: base + 8, size: 7.2, font: reg, color: SUAVE });
  };

  novaPagina();
  for (const g of grupos) {
    if (y - 22 - CARD_H < RODAPE) novaPagina();
    pg.drawRectangle({ x: M, y: y - 15, width: 4, height: 15, color: ACENTO });
    pg.drawText(textoPdf(g.titulo), { x: M + 10, y: y - 12, size: 12, font: neg, color: ESCURO });
    const n = `${g.cartoes.length} ${g.cartoes.length === 1 ? "produto" : "produtos"}`;
    pg.drawText(n, { x: M + 16 + neg.widthOfTextAtSize(textoPdf(g.titulo), 12), y: y - 12, size: 8.5, font: reg, color: SUAVE });
    y -= 24;
    for (let k = 0; k < g.cartoes.length; k += COLS) {
      if (y - CARD_H < RODAPE) novaPagina();
      g.cartoes.slice(k, k + COLS).forEach((c, j) => desenharCartao(c, M + j * (CW + GAP), y));
      y -= CARD_H + GAP;
    }
    y -= 6;
  }

  // rodapé com o número da página
  const aviso = textoPdf(`Preços para ${rep}, válidos em ${dia}, sujeitos a alteração sem aviso. Uso exclusivo do representante.`);
  const contato = "R.G.A Indústria e Ferramentaria de Precisão  |  (22) 2010-1366  |  comercial.r.g.a@gmail.com  |  rgaindustria.com.br";
  paginas.forEach((p, k) => {
    p.drawLine({ start: { x: M, y: 30 }, end: { x: W - M, y: 30 }, thickness: 0.6, color: BORDA });
    for (const [l, yy] of [[quebrar(aviso, reg, 7, W - 2 * M - 60, 1)[0] ?? "", 20], [textoPdf(contato), 11]] as [string, number][]) p.drawText(l, { x: M, y: yy, size: 7, font: reg, color: SUAVE });
    const t = `${k + 1}/${paginas.length}`;
    p.drawText(t, { x: W - M - neg.widthOfTextAtSize(t, 8), y: 20, size: 8, font: neg, color: ESCURO });
  });

  return pdf.save();
}
