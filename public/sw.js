// App R.G.A: guarda só arquivos fixos (ícones, estilos, scripts) para abrir rápido.
// As telas e os dados vêm sempre da internet; sem conexão aparece um aviso.
// Área do representante (/rep): funciona sem internet. Cada tela aberta fica guardada no aparelho (catálogo com preços,
// pedidos, comissões, clientes) e as fotos dos produtos também; ao sair da conta, tudo isso é apagado.
const CACHE = "rga-v1";
const CACHE_REP = "rga-rep-v1";
const OFFLINE = "/offline";
const REP_TELAS = ["/rep", "/rep/pedido", "/rep/pedidos", "/rep/clientes", "/rep/comissoes", "/rep/conta"];
const REP_FORA = ["/rep/entrar", "/rep/cadastro", "/rep/esqueci", "/rep/redefinir", "/rep/material", "/rep/nota", "/rep/comprovante", "/rep/catalogo-pdf", "/rep/manifest.webmanifest"];
const ehRep = (p) => (p === "/rep" || p.startsWith("/rep/")) && !REP_FORA.some((f) => p === f || p.startsWith(f + "/") || p.startsWith(f + "?"));

async function guardarRep(req, res) {
  if (!res || !res.ok || res.redirected) return;
  const c = await caches.open(CACHE_REP);
  await c.put(req, res);
}

async function aquecerRep() {
  await Promise.all(REP_TELAS.map(async (t) => {
    try {
      const res = await fetch(t, { credentials: "same-origin", headers: { "x-aquecer": "1" } });
      if (res.ok && !res.redirected && new URL(res.url).pathname === t) await guardarRep(new Request(t), res);
    } catch {}
  }));
}

self.addEventListener("message", (e) => {
  if (e.data && e.data.tipo === "rep-aquecer") e.waitUntil(aquecerRep());
  if (e.data && e.data.tipo === "rep-sair") e.waitUntil(caches.delete(CACHE_REP));
});

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, "/app/icone-192.png", "/marca/logo-claro.png"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== CACHE_REP).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // fotos dos produtos (vêm do site rgaindustria.com.br): guarda para ver o catálogo sem internet
  if (url.origin !== self.location.origin) {
    if (req.destination === "image" && /(^|\.)rgaindustria\.com\.br$/.test(url.hostname)) {
      e.respondWith(caches.open(CACHE_REP).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; }))));
    }
    return;
  }

  if (req.mode === "navigate" && (url.pathname === "/rep/entrar" || url.pathname === "/rep/cadastro")) {
    // tela de entrar = ninguém logado: apaga o que estava guardado do representante anterior
    e.respondWith(caches.delete(CACHE_REP).then(() => fetch(req)).catch(() => caches.match(OFFLINE)));
    return;
  }

  if (req.mode === "navigate" && ehRep(url.pathname)) {
    e.respondWith(
      fetch(req)
        .then((res) => { const copia = res.clone(); e.waitUntil(guardarRep(req, copia)); return res; })
        .catch(async () => {
          const c = await caches.open(CACHE_REP);
          return (await c.match(req)) || (await c.match(url.pathname)) || (await c.match(new Request(url.pathname))) || (await c.match("/rep")) || caches.match(OFFLINE);
        })
    );
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => caches.match(OFFLINE)));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/app/") || url.pathname.startsWith("/marca/") || url.pathname.startsWith("/_next/image")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copia = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copia));
            }
            return res;
          })
      )
    );
  }
});

// Avisos do sistema (notificação push): mostra o aviso e, ao tocar, abre a tela certa.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { texto: e.data ? e.data.text() : "" }; }
  e.waitUntil(
    self.registration.showNotification(d.titulo || "Sistema R.G.A", {
      body: d.texto || "",
      icon: "/app/icone-192.png",
      badge: "/app/icone-192.png",
      tag: d.tag || undefined,
      data: { link: d.link || "/" },
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const alvo = new URL((e.notification.data && e.notification.data.link) || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      for (const j of janelas) {
        if (j.url.startsWith(self.location.origin) && "focus" in j) { j.navigate(alvo); return j.focus(); }
      }
      return self.clients.openWindow(alvo);
    })
  );
});
