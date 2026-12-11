/*
 * Service Worker — PWA 离线缓存（ADR 0018 方案 C：静态站 network-first + cache-first 混合）。
 *
 * 策略（为什么不是「全 precache」也不是「全 network-first」）：
 * - 全 precache 不可行：2652 个页面（921 城 × 2 语 + 时区页 + 国家页），装进缓存等于
 *   让每个访客下载整个站点——静态站的带宽纪律不允许。
 * - HTML 全 network-first 也不行：工具站的价值就在「没有网也能看时间」，
 *   页面离线不可用等于 PWA 白做。
 * - 所以：**核心壳 precache**（首页 + 主要工具页），**其余导航 network-first**
 *   （在线时拿最新，离线时退回已缓存版本，都没缓存就退回首页壳——
 *   用户至少能看到时间，而不是 Chrome 的恐龙）。
 * - 静态资产（/_astro/、图片、字体）cache-first：文件名带 hash，缓存即正确。
 *
 * 版本纪律：CACHE_VERSION 变更（哪怕只是内容更新）触发 activate 全量清理旧版本。
 * 2652 页面是静态构建的产物，HTML 缓存过期靠这个版本号——改了内容就 bump。
 */
const CACHE_VERSION = 'wc-v1';
const CORE_SHELL = [
  '/',
  '/clock/',
  '/cities/',
  '/zones/',
  '/countries/',
  '/guides/',
  '/converter/',
  '/meeting/',
  '/play/',
  '/earth/',
  '/facts/',
  '/about/',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/offline-fallback.html',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 静态资产：文件名带 hash，cache-first 永远正确
  if (url.pathname.startsWith('/_astro/') || /\.(png|svg|webp|jpg|woff2?|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
            return res;
          }),
      ),
    );
    return;
  }

  // 导航（HTML）：network-first，离线退缓存，再退离线兜底页
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_VERSION);
          return (
            (await cache.match(request)) ??
            (await cache.match(url.pathname.replace(/\/en\//, '/'))) ??
            (await cache.match('/')) ??
            (await cache.match('/offline-fallback.html')) ??
            new Response('offline', { status: 503 })
          );
        }),
    );
  }
});
