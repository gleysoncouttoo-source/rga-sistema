import "server-only";
import { headers } from "next/headers";

/** Endereço do sistema (https://...) a partir do pedido atual, para montar links de e-mail. */
export async function baseUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "rga-sistema.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
