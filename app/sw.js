// Аккордий: офлайн. Версия кэша = precache.json.version (sha1 от файлов), собирается в CI.
const PREFIX = 'akkordiy-';
let cacheNamePromise = null;

function scopeUrl(path) { return new URL(path, self.registration.scope).href; }

async function loadList() {
  const r = await fetch(scopeUrl('precache.json'), { cache: 'no-store' });
  if (!r.ok) throw new Error('precache.json: ' + r.status);
  return r.json();
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const { version, files } = await loadList();
    const cache = await caches.open(PREFIX + version);
    // По одному файлу, мимо HTTP-кэша: кэш должен быть целиком свежим.
    for (const f of files) {
      const res = await fetch(scopeUrl(f), { cache: 'reload' });
      if (!res.ok) throw new Error(f + ': ' + res.status);
      await cache.put(scopeUrl(f), res);
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const { version } = await loadList().catch(() => ({ version: null }));
    if (version) {
      for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== PREFIX + version) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Самый новый наш кэш (на случай, когда сети нет и precache.json не достать).
async function currentCache() {
  if (!cacheNamePromise) {
    cacheNamePromise = (async () => {
      const names = (await caches.keys()).filter((k) => k.startsWith(PREFIX));
      return names.length ? names[names.length - 1] : null;
    })();
    cacheNamePromise.then(() => { cacheNamePromise = null; });
  }
  const name = await cacheNamePromise;
  return name ? caches.open(name) : null;
}

function rangeResponse(res, rangeHeader) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
  if (!m || (m[1] === '' && m[2] === '')) return res;
  return res.arrayBuffer().then((buf) => {
    const size = buf.byteLength;
    let start; let end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    return new Response(buf.slice(start, end + 1), {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1),
      },
    });
  });
}

async function handle(request) {
  const url = new URL(request.url);
  const cache = await currentCache();
  if (!cache) return fetch(request);
  let key = url.href;
  const scopePath = new URL(self.registration.scope).pathname;
  if (request.mode === 'navigate' || url.pathname === scopePath || url.pathname === scopePath + 'index.html') key = scopeUrl('index.html');
  else key = url.origin + url.pathname; // без query: ?dev=1 и т.п.
  const hit = await cache.match(key);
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
