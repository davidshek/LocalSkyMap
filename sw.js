/**
 * sw.js — Offline-first Service Worker for LocalSkyMap PWA.
 *
 * Strategy:
 *  - Cross-origin APIs (Open-Meteo, HKO, CARTO tiles, Overpass): bypass SW completely.
 *  - Same-origin App Shell (HTML / JS / CSS / manifest): Network-First with 4s timeout
 *    so iPhone Safari / Home Screen PWA always gets new updates on first load,
 *    while falling back cleanly to cache with zero signal on a mountain!
 *  - Large static astronomical catalogs & icons (data/*.json, assets/*): Cache-First.
 */

const CACHE_NAME = "localskymap-v24";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/style.css",
  "./js/app.js",
  "./js/astro.js",
  "./js/astro-calendar.js",
  "./js/camera.js",
  "./js/comets.js",
  "./js/iau-chart.js",
  "./js/jupiter-moons.js",
  "./js/landmarks.js",
  "./js/learning.js",
  "./js/map-picker.js",
  "./js/moon-atlas.js",
  "./js/satellites.js",
  "./js/search.js",
  "./js/star-hopping.js",
  "./js/vault.js",
  "./js/visibility.js",
  "./js/visibility-chart.js",
  "./js/weather.js",
  "./js/light-pollution.js",
  "./js/sensors.js",
  "./js/renderer.js",
  "./data/stars.json",
  "./data/constellations.json",
  "./data/constellation_bounds.json",
  "./data/milkyway.json",
  "./data/dsos.json",
  "./data/dsos_ngc.json",
  "./data/skycultures/manifest.json",
  "./data/skycultures/chinese.json",
  "./data/skycultures/star_names.json",
  "./data/moon_features.json",
  "./data/comets.json",
  "./assets/moon_lro_nearside.jpg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function isAppShellRequest(pathname) {
  return (
    pathname.endsWith("/") ||
    pathname.endsWith(".html") ||
    pathname.endsWith(".js") ||
    pathname.endsWith(".css") ||
    pathname.endsWith("manifest.json")
  );
}

function fetchWithTimeout(request, ms = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("SW network timeout")), ms);
    fetch(request, { cache: "no-cache" })
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const reqUrl = new URL(event.request.url);
  // Never intercept cross-origin live APIs or map tiles
  if (reqUrl.origin !== self.location.origin) return;

  if (isAppShellRequest(reqUrl.pathname)) {
    // Network-First for App Shell: always fresh when online, instant cache fallback offline
    event.respondWith(
      fetchWithTimeout(event.request, 4000)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request).then((cached) => cached || caches.match("./index.html"))
        )
    );
    return;
  }

  // Cache-First for large static star catalogs & icons
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => new Response("", { status: 503 }));
    })
  );
});
