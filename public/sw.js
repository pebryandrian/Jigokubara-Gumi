/* Service worker minimal agar aplikasi dapat dipasang (Add to Home Screen).
 * Sengaja TIDAK menyimpan cache: semua permintaan tetap ke jaringan agar data
 * keuangan selalu terbaru. Navigasi (mode "navigate") dibiarkan sepenuhnya
 * pada browser supaya redirect middleware (mis. ke /login) tidak terblokir. */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.mode === "navigate") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(fetch(request));
});
