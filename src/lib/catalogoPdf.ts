// Catálogo virtual em PDF da Área do representante.
// Capa (nome do representante, data), tabela de preços resumida e depois 1 produto por página:
// foto grande, fotos menores, nome, código, descrição e os 3 preços já com a condição do representante.
// Sem banco aqui: quem chama passa os produtos e a função que carrega cada foto (JPEG ou PNG).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";

type Precos = { atacado_avista: number; cartao: number; parcelado_atacado: number };
export type ProdutoPdf = {
  id: string; nome: string; categoria: string; uso?: string | null; acabamento?: string | null; descricao?: string | null; codigo: string | null; fotos: string[];
  linhas: { variacao: string; codigo: string; precos: Precos | null; prazo: string; minimo: number | null; foto: string | null }[];
};
export type DadosCatalogo = {
  produtos: ProdutoPdf[];
  repNome: string;
  geradoEm: Date;
  minimoTotal?: number | null;
  logoClaro?: Uint8Array | null; // PNG branco (fundo escuro)
  logoEscuro?: Uint8Array | null; // PNG preto (fundo claro)
  carregarFoto: (url: string, tamanho: "grande" | "pequena") => Promise<Uint8Array | null>; // JPEG ou PNG, ou null
};

// seções na ordem do catálogo: fechaduras separadas pelo uso, depois maçanetas e acessórios
const SECOES: [string, string][] = [
  ["fechaduras|sobrepor", "Fechaduras de sobrepor"], ["fechaduras|externa", "Fechaduras externas"], ["fechaduras|quarto", "Fechaduras internas"],
  ["fechaduras|banheiro", "Fechaduras de banheiro"], ["fechaduras|", "Fechaduras"], ["macanetas|", "Maçanetas"], ["acessorios|", "Acessórios"],
];
const secaoDe = (p: { categoria: string; uso?: string | null }) => {
  const k = `${p.categoria}|${p.uso ?? ""}`;
  return SECOES.some((s) => s[0] === k) ? k : SECOES.some((s) => s[0] === `${p.categoria}|`) ? `${p.categoria}|` : p.categoria;
};

const cor = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const ESCURO = cor("#181A1D"), GRAFITE = cor("#2E3237"), SUAVE = cor("#585E66"), BORDA = cor("#E2E4E7");
const FUNDO_FOTO = cor("#F3F5F7"), ACENTO = cor("#F5A623"), CINZA = cor("#A9AFB6"), BRANCO = rgb(1, 1, 1);

const W = 595.28, H = 841.89, M = 40;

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
  let atual = "", usadas = 0;
  for (const p of palavras) {
    const teste = atual ? `${atual} ${p}` : p;
    if (font.widthOfTextAtSize(teste, size) <= largura || !atual) { atual = teste; usadas++; continue; }
    linhas.push(atual);
    if (linhas.length === maxLinhas) { atual = ""; break; }
    atual = p; usadas++;
  }
  if (atual && linhas.length < maxLinhas) linhas.push(atual);
  if (usadas < palavras.length && linhas.length) {
    let u = linhas[linhas.length - 1];
    while (u && font.widthOfTextAtSize(u + "...", size) > largura) u = u.slice(0, -1);
    linhas[linhas.length - 1] = u.trimEnd() + "...";
  }
  return linhas;
}

type Pagina = { secao: string; nome: string; codigo: string; descricao: string; acabamento: string; precos: Precos | null; prazo: string; minimo: number | null; fotos: string[] };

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
  const logoClaro = d.logoClaro ? await pdf.embedPng(d.logoClaro).catch(() => null) : null;
  const logoEscuro = d.logoEscuro ? await pdf.embedPng(d.logoEscuro).catch(() => null) : null;

  // uma página por opção vendável, na ordem das seções
  const itens: Pagina[] = [];
  const ordem = [...SECOES.map((c) => c[0]), ...new Set(d.produtos.map(secaoDe).filter((c) => !SECOES.some((x) => x[0] === c)))];
  for (const sec of ordem) {
    const titulo = SECOES.find((c) => c[0] === sec)?.[1] ?? sec.replace(/\|$/, "");
    for (const p of d.produtos.filter((x) => secaoDe(x) === sec)) {
      for (const l of p.linhas) {
        itens.push({
          secao: titulo, nome: l.variacao ? `${p.nome} - ${l.variacao}` : p.nome, codigo: l.codigo || p.codigo || "",
          descricao: (p.descricao ?? "").trim(), acabamento: (p.acabamento ?? "").trim(),
          precos: l.precos, prazo: l.prazo, minimo: l.minimo,
          fotos: [...new Set([l.foto, ...p.fotos].filter((f): f is string => !!f))].slice(0, 7),
        });
      }
    }
  }

  // fotos: a 1ª de cada produto grande, as outras pequenas; carrega em paralelo, poucas por vez
  const pedidos: [string, "grande" | "pequena"][] = [];
  const vistos = new Set<string>();
  for (const it of itens) it.fotos.forEach((f, k) => { const t = k === 0 ? "grande" : "pequena"; if (!vistos.has(t + f)) { vistos.add(t + f); pedidos.push([f, t]); } });
  const fotos = new Map<string, PDFImage | null>();
  let n = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (n < pedidos.length) {
      const [u, t] = pedidos[n++];
      const b = await d.carregarFoto(u, t).catch(() => null);
      let img: PDFImage | null = null;
      if (b && b.length > 4) img = await (b[0] === 0x89 && b[1] === 0x50 ? pdf.embedPng(b) : pdf.embedJpg(b)).catch(() => null);
      fotos.set(t + u, img);
    }
  }));
  const foto = (u: string, t: "grande" | "pequena") => fotos.get(t + u) ?? (t === "pequena" ? fotos.get("grande" + u) : null) ?? null;
  // só entram produtos com foto; a foto principal é a 1ª que carregou
  for (const it of itens) it.fotos = it.fotos.filter((u, k) => !!foto(u, k === 0 ? "grande" : "pequena"));
  for (let k = itens.length - 1; k >= 0; k--) if (!itens[k].fotos.length) itens.splice(k, 1);
  for (const it of itens) if (!fotos.get("grande" + it.fotos[0])) {
    const u = it.fotos[0], b = await d.carregarFoto(u, "grande").catch(() => null);
    if (b && b.length > 4) fotos.set("grande" + u, await (b[0] === 0x89 && b[1] === 0x50 ? pdf.embedPng(b) : pdf.embedJpg(b)).catch(() => null));
  }

  const texto = (pg: PDFPage, t: string, x: number, y: number, size: number, font: PDFFont, color: RGB) => pg.drawText(textoPdf(t), { x, y, size, font, color });
  const direita = (pg: PDFPage, t: string, xd: number, y: number, size: number, font: PDFFont, color: RGB) => texto(pg, t, xd - font.widthOfTextAtSize(textoPdf(t), size), y, size, font, color);
  const centro = (pg: PDFPage, t: string, y: number, size: number, font: PDFFont, color: RGB) => texto(pg, t, (W - font.widthOfTextAtSize(textoPdf(t), size)) / 2, y, size, font, color);
  const imagemEm = (pg: PDFPage, img: PDFImage, x: number, y: number, w: number, h: number, folga: number) => {
    const esc = Math.min((w - 2 * folga) / img.width, (h - 2 * folga) / img.height);
    const iw = img.width * esc, ih = img.height * esc;
    pg.drawImage(img, { x: x + (w - iw) / 2, y: y + (h - ih) / 2, width: iw, height: ih });
  };

  // ───── capa ─────
  const capa = pdf.addPage([W, H]);
  capa.drawRectangle({ x: 0, y: 0, width: W, height: H, color: ESCURO });
  const meio = H * 0.46;
  if (logoClaro) { const lw = 240, lh = (logoClaro.height / logoClaro.width) * lw; capa.drawImage(logoClaro, { x: (W - lw) / 2, y: H - 110 - lh, width: lw, height: lh }); }
  capa.drawRectangle({ x: (W - 60) / 2, y: meio + 104, width: 60, height: 3, color: ACENTO });
  centro(capa, "CATÁLOGO DE PRODUTOS", meio + 66, 30, neg, BRANCO);
  centro(capa, "Fechaduras, maçanetas e acessórios", meio + 40, 13, reg, CINZA);
  const caixaY = meio - 142, caixaH = 112;
  capa.drawRectangle({ x: M + 30, y: caixaY, width: W - 2 * M - 60, height: caixaH, color: cor("#24272B") });
  capa.drawRectangle({ x: M + 30, y: caixaY, width: 4, height: caixaH, color: ACENTO });
  const linhaCapa = (rot: string, val: string, y: number) => { texto(capa, rot.toUpperCase(), M + 56, y + 17, 8, neg, ACENTO); texto(capa, val, M + 56, y, 15, neg, BRANCO); };
  linhaCapa("Representante", rep, caixaY + caixaH - 46);
  linhaCapa("Gerado em", `${dia} às ${hora}`, caixaY + caixaH - 94);
  capa.drawRectangle({ x: M, y: 96, width: W - 2 * M, height: 0.6, color: GRAFITE });
  texto(capa, "R.G.A Indústria e Ferramentaria de Precisão", M, 74, 10, neg, BRANCO);
  texto(capa, "Estrada de Salinas, 40  |  Nova Friburgo/RJ  |  CEP 28635-000", M, 59, 8.5, reg, CINZA);
  texto(capa, "(22) 2010-1366  |  WhatsApp (22) 99279-7264  |  comercial.r.g.a@gmail.com  |  rgaindustria.com.br", M, 46, 8.5, reg, CINZA);
  texto(capa, `Preços exclusivos para ${rep}, válidos em ${dia} e sujeitos a alteração sem aviso.`, M, 28, 7.5, reg, CINZA);

  // ───── cabeçalho das páginas internas ─────
  const paginas: PDFPage[] = [];
  const nova = (titulo: string) => {
    const pg = pdf.addPage([W, H]);
    paginas.push(pg);
    if (logoEscuro) { const lh = 22, lw = (logoEscuro.width / logoEscuro.height) * lh; pg.drawImage(logoEscuro, { x: M, y: H - 26 - lh, width: lw, height: lh }); }
    direita(pg, "CATÁLOGO DE PRODUTOS", W - M, H - 34, 8, neg, ESCURO);
    direita(pg, `${rep}  |  ${dia}`, W - M, H - 45, 7.5, reg, SUAVE);
    pg.drawRectangle({ x: M, y: H - 58, width: W - 2 * M, height: 0.8, color: BORDA });
    pg.drawRectangle({ x: M, y: H - 58.8, width: 46, height: 2.4, color: ACENTO });
    texto(pg, titulo.toUpperCase(), M, H - 80, 9, neg, ACENTO);
    return pg;
  };

  // ───── tabela de preços resumida ─────
  const LIN = 17.5, TOPO_TAB = H - 112;
  const colX = { nome: M + 8, cod: M + 232, pag: M + 318, av: W - M - 150, ca: W - M - 76, pa: W - M - 8 };
  let pgT: PDFPage | null = null, yT = 0, zebra = 0;
  const tabela: { pg: PDFPage; y: number; idx: number }[] = [];
  const cabTabela = () => {
    const pg = nova("Tabela de preços");
    pg.drawRectangle({ x: M, y: TOPO_TAB - 7, width: W - 2 * M, height: 22, color: ESCURO });
    texto(pg, "PRODUTO", colX.nome, TOPO_TAB, 7.5, neg, BRANCO);
    texto(pg, "CÓDIGO", colX.cod, TOPO_TAB, 7.5, neg, BRANCO);
    direita(pg, "PÁG.", colX.pag, TOPO_TAB, 7.5, neg, BRANCO);
    direita(pg, "À VISTA", colX.av, TOPO_TAB, 7.5, neg, ACENTO);
    direita(pg, "CARTÃO", colX.ca, TOPO_TAB, 7.5, neg, BRANCO);
    direita(pg, "PARCELADO", colX.pa, TOPO_TAB, 7.5, neg, BRANCO);
    pgT = pg; yT = TOPO_TAB - 26; zebra = 0;
  };
  let secAtual = "";
  itens.forEach((it, idx) => {
    if (!pgT || yT < 64 + (it.secao !== secAtual ? LIN : 0)) cabTabela();
    const pg = pgT!;
    if (it.secao !== secAtual) {
      secAtual = it.secao;
      if (yT < TOPO_TAB - 30) yT -= 6;
      texto(pg, it.secao.toUpperCase(), colX.nome, yT, 8, neg, ESCURO);
      pg.drawRectangle({ x: M, y: yT - 5, width: W - 2 * M, height: 0.8, color: ACENTO });
      yT -= LIN; zebra = 0;
    }
    if (zebra++ % 2) pg.drawRectangle({ x: M, y: yT - 5.5, width: W - 2 * M, height: LIN, color: FUNDO_FOTO });
    texto(pg, quebrar(it.nome, reg, 8, colX.cod - colX.nome - 8, 1)[0] ?? "", colX.nome, yT, 8, reg, ESCURO);
    texto(pg, it.codigo || "-", colX.cod, yT, 7.5, reg, SUAVE);
    if (it.precos) {
      direita(pg, reais(it.precos.atacado_avista), colX.av, yT, 8.5, neg, ESCURO);
      direita(pg, reais(it.precos.cartao), colX.ca, yT, 8, reg, ESCURO);
      direita(pg, reais(it.precos.parcelado_atacado), colX.pa, yT, 8, reg, ESCURO);
    } else direita(pg, "sob consulta", colX.pa, yT, 8, reg, SUAVE);
    tabela.push({ pg, y: yT, idx });
    yT -= LIN;
  });

  // ───── 1 produto por página ─────
  const inicioProdutos = paginas.length;
  for (const it of itens) {
    const pg = nova(it.secao);
    let y = H - 106;
    for (const l of quebrar(it.nome, neg, 17, W - 2 * M, 2)) { texto(pg, l, M, y, 17, neg, ESCURO); y -= 20; }
    const sub = [it.codigo ? `Cód. ${it.codigo}` : "", it.acabamento ? `Acabamento: ${it.acabamento}` : ""].filter(Boolean).join("      ");
    if (sub) { texto(pg, sub, M, y + 5, 9.5, reg, SUAVE); y -= 13; }
    if (it.descricao) for (const l of quebrar(it.descricao, reg, 9, W - 2 * M, 1)) { texto(pg, l, M, y + 3, 9, reg, SUAVE); y -= 12; }

    // fotos: do texto até o quadro do preço
    const PRECO_Y = 54, PRECO_H = 100;
    const fundo = PRECO_Y + PRECO_H + 10;
    const topo = y - 2;
    const extras = it.fotos.slice(1, 7);
    const TH = extras.length ? 76 : 0;
    const gy = fundo + (TH ? TH + 10 : 0), gh = topo - gy;
    pg.drawRectangle({ x: M, y: gy, width: W - 2 * M, height: gh, color: BRANCO, borderColor: BORDA, borderWidth: 0.8 });
    const principal = it.fotos[0] ? foto(it.fotos[0], "grande") : null;
    if (principal) imagemEm(pg, principal, M, gy, W - 2 * M, gh, 8);
    else centro(pg, "Foto em atualização", gy + gh / 2, 11, reg, CINZA);
    if (TH) {
      const cols = Math.max(4, extras.length), tw = (W - 2 * M - (cols - 1) * 8) / cols;
      extras.forEach((u, k) => {
        const x = M + k * (tw + 8);
        pg.drawRectangle({ x, y: fundo, width: tw, height: TH, color: BRANCO, borderColor: BORDA, borderWidth: 0.8 });
        const im = foto(u, "pequena");
        if (im) imagemEm(pg, im, x, fundo, tw, TH, 4);
      });
    }

    // quadro do preço
    pg.drawRectangle({ x: M, y: PRECO_Y, width: W - 2 * M, height: PRECO_H, color: ESCURO });
    pg.drawRectangle({ x: M, y: PRECO_Y, width: 5, height: PRECO_H, color: ACENTO });
    const px = M + 26, topoP = PRECO_Y + PRECO_H;
    if (it.precos) {
      texto(pg, "ATACADO À VISTA", px, topoP - 26, 8.5, neg, ACENTO);
      texto(pg, reais(it.precos.atacado_avista), px, topoP - 60, 32, neg, BRANCO);
      texto(pg, "por unidade", px, topoP - 77, 8.5, reg, CINZA);
    } else {
      texto(pg, "PREÇO", px, topoP - 26, 8.5, neg, ACENTO);
      texto(pg, "Sob consulta", px, topoP - 58, 24, neg, BRANCO);
    }
    const cx = M + 262;
    pg.drawRectangle({ x: cx - 20, y: PRECO_Y + 16, width: 0.8, height: PRECO_H - 32, color: GRAFITE });
    if (it.precos) {
      texto(pg, "CARTÃO DE CRÉDITO", cx, topoP - 26, 7.5, neg, CINZA);
      texto(pg, reais(it.precos.cartao), cx, topoP - 43, 14, neg, BRANCO);
      texto(pg, "PARCELADO ATACADO", cx, topoP - 62, 7.5, neg, CINZA);
      texto(pg, reais(it.precos.parcelado_atacado), cx, topoP - 79, 14, neg, BRANCO);
    }
    const ix = W - M - 118;
    pg.drawRectangle({ x: ix - 20, y: PRECO_Y + 16, width: 0.8, height: PRECO_H - 32, color: GRAFITE });
    texto(pg, "PRAZO DE ENTREGA", ix, topoP - 26, 7.5, neg, CINZA);
    texto(pg, quebrar(it.prazo || "A combinar", neg, 11, 108, 1)[0] ?? "", ix, topoP - 43, 11, neg, BRANCO);
    texto(pg, "QUANTIDADE MÍNIMA", ix, topoP - 62, 7.5, neg, CINZA);
    texto(pg, it.minimo ? `${it.minimo} unidades` : "Sem mínimo", ix, topoP - 79, 11, neg, BRANCO);
  }

  // página de cada produto na tabela de preços (capa = 1)
  for (const t of tabela) direita(t.pg, String(inicioProdutos + t.idx + 2), colX.pag, t.y, 7.5, reg, SUAVE);

  // rodapé
  const total = paginas.length + 1;
  paginas.forEach((p, k) => {
    p.drawRectangle({ x: M, y: 40, width: W - 2 * M, height: 0.6, color: BORDA });
    texto(p, "R.G.A Indústria e Ferramentaria de Precisão  |  (22) 2010-1366  |  comercial.r.g.a@gmail.com  |  rgaindustria.com.br", M, 28, 7, reg, SUAVE);
    texto(p, `Preços para ${rep}, válidos em ${dia}, sujeitos a alteração sem aviso.`, M, 18, 6.5, reg, CINZA);
    direita(p, `${k + 2} / ${total}`, W - M, 28, 8, neg, ESCURO);
  });

  return pdf.save();
}
