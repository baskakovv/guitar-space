// Аккордий: офлайн. VERSION подставляет CI (build_precache.py --stamp-sw); локально остаётся '__VERSION__' (dev).
const VERSION = '__VERSION__';
importScripts('sw-lib.js');
const { PREFIX, cacheKey, rangeResponse, pool } = self.SWLIB;
const DEV = VERSION === '__VERSION__';

function scopeUrl(path) { return new URL(path, self.registration.scope).href; }

async function loadList() {
  const r = await fetch(scopeUrl('precache.json'), { cache: 'no-store' });
  if (!r.ok) throw new Error('precache.json: ' + r.status);
  return r.json();
}

// Кэш именно этой версии воркера. В dev (без штампа) берём самый новый.
async function myCache() {
  if (!DEV) return caches.open(PREFIX + VERSION);
  const names = (await caches.keys()).filter((k) => k.startsWith(PREFIX));
  return names.length ? caches.open(names[names.length - 1]) : null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const { version, files } = await loadList();
    if (!DEV && version !== VERSION) throw new Error(`версия списка ${version} != ${VERSION}`);
    const name = PREFIX + version;
    await caches.delete(name);
    const cache = await caches.open(name);
    try {
      // Всё или ничего: любая ошибка роняет установку и удаляет неполный кэш.
      await pool(files, 5, async (f) => {
        const res = await fetch(scopeUrl(f), { cache: 'reload' });
        if (!res.ok) throw new Error(f + ': ' + res.status);
        await cache.put(scopeUrl(f), res);
      });
    } catch (e) {
      await caches.delete(name);
      throw e;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Без сети: удаляем всё чужое. В dev оставляем самый новый кэш.
    const names = (await caches.keys()).filter((k) => k.startsWith(PREFIX));
    const keep = DEV ? names.slice(-1) : [PREFIX + VERSION];
    for (const k of names) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function handle(request) {
  const cache = await myCache();
  if (!cache) return fetch(request);
  const hit = await cache.match(cacheKey(request.url, self.registration.scope, request.mode));
  if (!hit) return fetch(request); // видео и всё остальное: сеть
  const range = request.headers.get('range');
  return range ? rangeResponse(hit, range) : hit;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/\/(sw\.js|precache\.json)$/.test(url.pathname)) return;
  event.respondWith(handle(request));
});
