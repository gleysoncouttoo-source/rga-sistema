// App instalável só da área do representante (abre direto no catálogo).
export const dynamic = "force-static";
export function GET() {
  return Response.json({
    id: "/rep",
    name: "R.G.A Representantes",
    short_name: "R.G.A Rep",
    description: "Catálogo, preços e pedidos dos representantes R.G.A",
    lang: "pt-BR",
    start_url: "/rep",
    scope: "/rep",
    display: "standalone",
    orientation: "portrait",
    background_color: "#181A1D",
    theme_color: "#181A1D",
    icons: [
      { src: "/app/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app/icone-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
