// Аккордий: офлайн. VERSION подставляет CI (build_precache.py --stamp-sw); локально остаётся '__VERSION__' (dev).
const VERSION = '__VERSION__';
importScripts('sw-lib.js');
const { PREFIX, cacheKey, rangeResponse, pool, withRetry, planInstall, sha16 } = self.SWLIB;
const FETCH_TIMEOUT_MS = 30000; // зависший запрос — как сетевая ошибка: повторяем
const SHA_KEY = 'precache-sha.json'; // внутри самого кэша: какой файл какого хэша там лежит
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
    const list = await loadList();
    const { version, files } = list;
    if (!DEV && version !== VERSION) throw new Error(`версия списка ${version} != ${VERSION}`);
    const entries = list.entries ?? files.map((url) => ({ url, sha: null }));
    const name = PREFIX + version;
    // прежний кэш (самый новый из чужих): оттуда берём файлы, которые не менялись, и не качаем их заново
    const olds = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== name);
    let oldCache = null; let oldShas = null;
    if (olds.length) {
      try {
        oldCache = await caches.open(olds[olds.length - 1]);
        const r = await oldCache.match(scopeUrl(SHA_KEY));
        oldShas = r ? await r.json() : null;
        if (!oldShas || typeof oldShas !== 'object' || Array.isArray(oldShas)) oldShas = null; // битая карта хэшей: качаем всё
      } catch { oldCache = null; oldShas = null; }
    }
    await caches.delete(name);
    const cache = await caches.open(name);
    try {
      const { copy, fetchList } = planInstall(entries, oldCache ? oldShas : null);
      const have = {};
      const rest = [...fetchList];
      for (const e of copy) {
        // копию тоже сверяем с sha: повреждённый или подменённый файл в старом кэше не переезжает в новый
        let ok = false;
        try {
          const hit = await oldCache.match(scopeUrl(e.url));
          if (hit && (e.sha == null || (await sha16(await hit.clone().arrayBuffer())) === e.sha)) { await cache.put(scopeUrl(e.url), hit); have[e.url] = e.sha; ok = true; }
        } catch { ok = false; }
        if (!ok) rest.push(e);
      }
      // Всё или ничего: после повторов любая ошибка роняет установку и удаляет неполный кэш (прежний остаётся рабочим).
      await pool(rest, 5, async (e) => {
        await withRetry(async () => {
          const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined;
          const res = await fetch(scopeUrl(e.url), signal ? { cache: 'reload', signal } : { cache: 'reload' });
          if (!res.ok) {
            const err = new Error(e.url + ': ' + res.status);
            err.permanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429; // 408/429: сервер просит подождать
            throw err;
          }
          if (res.redirected) throw new Error(e.url + ': редирект (captive-портал?)');
          const type = (res.headers.get('Content-Type') || '').toLowerCase();
          if (type.includes('text/html') && !/(\.html?|\/)$/.test(e.url)) throw new Error(e.url + ': пришёл HTML вместо файла'); // страница входа вместо картинки
          const buf = await res.arrayBuffer();
          if (e.sha != null && (await sha16(buf)) !== e.sha) throw new Error(e.url + ': sha не совпал (файл изменился во время установки?)');
          await cache.put(scopeUrl(e.url), new Response(buf, { status: res.status, statusText: res.statusText, headers: res.headers }));
        });
        if (e.sha) have[e.url] = e.sha;
      });
      await cache.put(scopeUrl(SHA_KEY), new Response(JSON.stringify(have), { headers: { 'Content-Type': 'application/json' } }));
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
  if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/share-target')) { // «Поделиться → Аккордий»
    event.respondWith(self.SWLIB.handleShare(request, caches, Date.now()));
    return;
  }
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/\/(sw\.js|precache\.json)$/.test(url.pathname)) return;
  event.respondWith(handle(request));
});
