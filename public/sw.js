/**
 * Mostra os avisos do Farol quando o site está fechado. Só isso: não guarda páginas nem intercepta
 * pedidos, então nada aqui fica desatualizado.
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Sem conteúdo legível: ainda assim o navegador exige que algo apareça.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Farol", {
      body: data.body || "Há um aviso novo para você.",
      icon: "/icones/farol-192.png",
      badge: "/icones/selo-96.png",
      lang: "pt-BR",
      tag: data.tag || undefined,
      // Um grupo de avisos que substitui o anterior também precisa tocar.
      renotify: Boolean(data.tag),
      data: { url: data.url || "/notificacoes" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "/notificacoes", self.location.origin);
  // O aviso só abre páginas do próprio Farol, e numa janela nova: a que está aberta pode ter algo por salvar.
  const url = target.origin === self.location.origin ? target.href : `${self.location.origin}/notificacoes`;
  event.waitUntil(self.clients.openWindow(url));
});
