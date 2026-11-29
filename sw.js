/* Service worker — required for Chrome's install prompt.
   Bump CACHE whenever you ship changed files, or returning viewers keep
   the old shell: a cache-first worker will happily serve last week's app. */
const CACHE = "app-v9";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./css/app.css",
  "./js/main.js", "./js/real.js", "./textures/real-floor.jpg", "./textures/real-wall-living.jpg", "./textures/real-wall-room.jpg", "./js/state.js", "./js/editor2d.js", "./js/scene3d.js", "./js/rooms.js",
  "./js/autodetect.js", "./js/catalog.js", "./js/materials.js", "./js/sample.js", "./js/env3d.js", "./js/models.js", "./js/snap.js",
  "./vendor/three.module.js", "./vendor/three.core.js", "./vendor/GLTFLoader.js", "./vendor/BufferGeometryUtils.js", "./vendor/SkeletonUtils.js", "./vendor/post.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())   // one missing file must not brick install
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // APIs and CDNs go straight to the network

  // Navigations: network first, so a deployed update is picked up immediately,
  // with the cached shell as the offline fallback.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // 정적 파일: 네트워크 우선(업데이트 즉시 반영), 오프라인이면 캐시 사용
  e.respondWith(
    fetch(req, { cache: "no-cache" }).then((res) => {
      if (res && res.status === 200 && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req))
  );
});
