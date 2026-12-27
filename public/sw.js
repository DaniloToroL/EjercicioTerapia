// Service worker: permite instalar la app y ver la rutina sin señal.
// - Las pantallas del atleta se guardan al abrirlas y, además, la app pide descargar por adelantado
//   las sesiones de los próximos días (mensaje "precache", ver src/components/athlete/offline-precache.tsx).
// - Con señal débil, si la red tarda más de NETWORK_TIMEOUT_MS se muestra la copia guardada.
// Los registros de series sin conexión se manejan en la app (cola local), no aquí.
const PAGES = "entrenamiento-paginas-v2";
const STATIC = "entrenamiento-static-v2";
const NETWORK_TIMEOUT_MS = 4000;
const MAX_STATIC = 400;
const MAX_ASSETS_PER_PAGE = 80;
// Tras guardar algo en una pantalla (acción del servidor), se vuelve a descargar su copia.
const REFRESH_AFTER_ACTION_MS = 8000;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== PAGES && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isAthletePage = (url) => url.origin === self.location.origin && (url.pathname === "/atleta" || url.pathname.startsWith("/atleta/"));
const isStatic = (url) => url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Respuesta HTML del atleta que sirve guardar: sin redirección (p. ej., al login) ni error. */
const cacheable = (res) => res.ok && !res.redirected && res.type === "basic" && (res.headers.get("content-type") || "").includes("text/html");

async function cachedPage(href) {
  const cache = await caches.open(PAGES);
  return cache.match(href, { ignoreVary: true });
}

async function trimStatic(cache) {
  const keys = await cache.keys();
  // Las entradas quedan en orden de llegada: se borran las más antiguas (de versiones anteriores).
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_STATIC)).map((k) => cache.delete(k)));
}

async function cacheStatic(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    trimStatic(cache);
  }
  return res;
}

/** JS, CSS y fuentes que usa una página, para que abra completa sin señal. */
async function cacheAssetsOf(html) {
  const paths = [...new Set(html.match(/\/_next\/static\/[^"'\s\\)<>]+/g) || [])].slice(0, MAX_ASSETS_PER_PAGE);
  const cache = await caches.open(STATIC);
  for (const path of paths) {
    const href = new URL(path, self.location.origin).href;
    if (await cache.match(href)) continue;
    try {
      const res = await fetch(href);
      if (res.ok) await cache.put(href, res);
    } catch {
      return;
    }
  }
  await trimStatic(cache);
}

async function savePage(href, res) {
  const html = await res.clone().text();
  const cache = await caches.open(PAGES);
  await cache.put(href, res);
  await cacheAssetsOf(html);
}

function offlinePage() {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin señal</title>
<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;text-align:center;color:#0a0a0a}a{display:inline-block;margin-top:16px;padding:10px 16px;border-radius:8px;background:#0a0a0a;color:#fff;text-decoration:none}</style></head>
<body><div><h1 style="font-size:1.25rem">Sin señal</h1><p>Esta pantalla no quedó guardada en el teléfono.</p><a href="/atleta">Ir a Hoy</a></div></body></html>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function navigate(event) {
  const href = event.request.url;
  const cached = await cachedPage(href);
  const network = fetch(event.request).then(async (res) => {
    if (cacheable(res)) await savePage(href, res.clone());
    return res;
  });
  // La descarga termina y se guarda aunque ya se haya mostrado la copia.
  event.waitUntil(network.catch(() => {}));
  if (!cached) {
    return network.catch(() => offlinePage());
  }
  return Promise.race([network.catch(() => cached), sleep(NETWORK_TIMEOUT_MS).then(() => cached)]);
}

/** Descarga por adelantado las pantallas que pide la app y borra las sesiones que ya no están en la lista. */
async function precache(paths) {
  const wanted = new Set();
  let ok = 0;
  for (const path of paths.slice(0, 40)) {
    const url = new URL(path, self.location.origin);
    if (!isAthletePage(url)) continue;
    wanted.add(url.href);
    try {
      const res = await fetch(url.href, { credentials: "same-origin" });
      if (!cacheable(res)) continue;
      await savePage(url.href, res);
      ok++;
    } catch {
      return; // sin red: quedan las copias anteriores
    }
  }
  if (!ok) return;
  const cache = await caches.open(PAGES);
  for (const req of await cache.keys()) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/atleta/sesion/") && !wanted.has(url.href)) await cache.delete(req);
  }
}

const pendingRefresh = new Map();

async function refreshLater(href) {
  const token = {};
  pendingRefresh.set(href, token);
  await sleep(REFRESH_AFTER_ACTION_MS);
  if (pendingRefresh.get(href) !== token) return; // llegó otra acción: esa hará la descarga
  pendingRefresh.delete(href);
  if (!(await cachedPage(href))) return;
  try {
    const res = await fetch(href, { credentials: "same-origin" });
    if (cacheable(res)) await savePage(href, res);
  } catch {
    // sin red: la copia se actualiza en la próxima descarga
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "precache" && Array.isArray(data.urls)) event.waitUntil(precache(data.urls.filter((u) => typeof u === "string")));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // Acciones del servidor (guardar una serie, etc.): la petición sigue su curso normal y,
  // unos segundos después, se actualiza la copia guardada de esa pantalla.
  if (req.method === "POST") {
    if (isAthletePage(url) && req.headers.has("next-action")) event.waitUntil(refreshLater(url.href));
    return;
  }
  if (req.method !== "GET") return;

  // Archivos estáticos con hash: primero caché.
  if (isStatic(url)) {
    event.respondWith(cacheStatic(req));
    return;
  }

  // Pantallas del atleta: primero red; sin señal o con señal muy lenta, la última copia guardada.
  if (req.mode === "navigate" && isAthletePage(url)) event.respondWith(navigate(event));
});
