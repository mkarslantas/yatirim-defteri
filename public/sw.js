// Basit service worker (§1): statik varlıklar önbellekten, sayfalar ağdan (ağ yoksa son kopya).
// Ağ yokken verilen eski kopyaya <html data-cevrimdisi="<kaydedildiği an>"> eklenir; sayfa üstte uyarı gösterir.
const STATIC = "yd-static-v2";
const PAGES = "yd-pages-v1";
// Her güncellemede yeni dosya adları gelir; eskiler birikmesin diye en yeni bu kadarı tutulur.
const STATIC_MAX = 400;
const PAGES_MAX = 60;

async function trim(cache, max) {
  const keys = await cache.keys(); // eklenme sırasıyla
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![STATIC, PAGES].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone()).then(() => trim(c, STATIC_MAX));
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            e.waitUntil(
              copy.text().then(async (body) => {
                const headers = new Headers(copy.headers);
                headers.set("x-yd-kayit", new Date().toISOString());
                const c = await caches.open(PAGES);
                await c.put(req, new Response(body, { status: 200, headers }));
                await trim(c, PAGES_MAX);
              }),
            );
          }
          return res;
        })
        .catch(async () => {
          const r = await caches.match(req);
          if (!r) return new Response("Çevrimdışı: bu sayfa daha önce açılmamış.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
          const at = r.headers.get("x-yd-kayit") || "";
          const body = (await r.text()).replace("<html", `<html data-cevrimdisi="${at}"`);
          return new Response(body, { status: 200, headers: r.headers });
        }),
    );
  }
});

// Oturum kapatılınca (giriş sayfası açılınca) saklanan sayfa kopyaları silinir.
self.addEventListener("message", (e) => {
  if (e.data === "oturum-kapandi") e.waitUntil(caches.delete(PAGES));
});

// Web Push (bildirim kutusu → telefon). Yük: { title, body, url, tag }.
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "Yatırım Defteri", body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || "Yatırım Defteri", {
      body: d.body || "",
      tag: d.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: d.url || "/bildirimler" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/bildirimler", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(url).catch(() => {});
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
