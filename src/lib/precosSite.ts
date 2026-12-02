// Preços de representante: o Sistema R.G.A é a fonte; a Área do representante do site (rgaindustria.com.br) lê daqui.
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

export function siteAutorizado(req: Request) {
  const token = process.env.SITE_API_TOKEN;
  const enviado = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || enviado.length !== token.length) return false;
  return timingSafeEqual(Buffer.from(enviado), Buffer.from(token));
}

export type PrecoSite = { codigo: string; atacado_avista: number | null; cartao: number | null; parcelado_atacado: number | null };

const r2 = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
export const limparPreco = r2;

/** Produtos com os 3 preços de representante preenchidos (só esses o site passa a seguir). */
export async function precosParaSite(): Promise<PrecoSite[]> {
  const itens = await db.item.findMany({
    where: { tipo: "produto", ativo: true, codigo: { not: null }, precoRepAvista: { not: null }, precoRepCartao: { not: null }, precoRepParcelado: { not: null } },
    select: { codigo: true, precoRepAvista: true, precoRepCartao: true, precoRepParcelado: true },
    orderBy: { codigo: "asc" },
  });
  return itens.map((i) => ({ codigo: i.codigo!, atacado_avista: i.precoRepAvista, cartao: i.precoRepCartao, parcelado_atacado: i.precoRepParcelado }));
}

export async function marcarLeituraSite() {
  const valor = new Date().toISOString();
  await db.configuracao.upsert({ where: { chave: "precosSiteLidoEm" }, update: { valor }, create: { chave: "precosSiteLidoEm", valor } });
}

export async function ultimaLeituraSite(): Promise<Date | null> {
  const c = await db.configuracao.findUnique({ where: { chave: "precosSiteLidoEm" } });
  return c ? new Date(c.valor) : null;
}
