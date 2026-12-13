// Чистые функции service worker'а. Классический скрипт: грузится через importScripts в sw.js,
// а в тестах импортируется из node (кладёт всё в globalThis.SWLIB).
(function (root) {
  const PREFIX = 'akkordiy-';

  // Ключ кэша для запроса: query отбрасывается, ./ и index.html -> index.html.
  function cacheKey(url, scope, mode) {
    const u = new URL(url);
    const s = new URL(scope);
    if (mode === 'navigate' || u.pathname === s.pathname || u.pathname === s.pathname + 'index.html') {
      return new URL('index.html', scope).href;
    }
    return u.origin + u.pathname;
  }

  // Ответ на Range из целого кэшированного ответа. Multi-range не поддерживаем: отдаём целиком (200).
  async function rangeResponse(res, rangeHeader) {
    const m = /^bytes=(\d*)-(\d*)$/.exec((rangeHeader || '').trim());
    if (!m || (m[1] === '' && m[2] === '')) return res;
    const buf = await res.arrayBuffer();
    const size = buf.byteLength;
    const type = res.headers.get('Content-Type') || 'application/octet-stream';
    let start; let end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
    if (size === 0 || start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Type': type, 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' } });
    }
    return new Response(buf.slice(start, end + 1), {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': type,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1),
      },
    });
  }

  // Параллельный пул: fn для каждого элемента, не больше n одновременно; первая ошибка отменяет остальное.
  async function pool(items, n, fn) {
    let i = 0; let failed = null;
    const worker = async () => {
      while (!failed && i < items.length) {
        const item = items[i++];
        try { await fn(item); } catch (e) { failed = failed || e; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
    if (failed) throw failed;
  }

  // Повтор с паузами: сеть на планшете моргает (смена Wi-Fi, роутер). Постоянные ошибки (err.permanent, например 404) не повторяем.
  async function withRetry(fn, { retries = 2, delays = [500, 1500], sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    for (let attempt = 0; ; attempt++) {
      try { return await fn(attempt); } catch (e) {
        if (e && e.permanent || attempt >= retries) throw e;
        await sleep(delays[Math.min(attempt, delays.length - 1)]);
      }
    }
  }

  // Первые 16 hex-символов SHA-1 (как в build_precache.py): проверка, что в кэш лёг ровно тот файл, что в списке.
  async function sha16(buf) {
    const d = await root.crypto.subtle.digest('SHA-1', buf);
    return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  }

  // Что копировать из прежнего кэша, а что качать: entries [{url, sha}] новый список, oldShas {url: sha} прежний. Без sha — качаем.
  function planInstall(entries, oldShas) {
    const copy = []; const fetchList = [];
    for (const e of entries) (oldShas && e.sha && oldShas[e.url] === e.sha ? copy : fetchList).push(e);
    return { copy, fetchList };
  }

  // «Поделиться → Аккордий» (песенник): входящие файлы живут в своём кэше. Он не начинается с PREFIX,
  // поэтому обновление приложения (activate) его не удаляет.
  const SHARE_CACHE = 'share-inbox';
  const isSongFile = (name) => /\.(gp[345x]?|mid|midi|xml|musicxml|mxl)$/i.test(String(name || ''));
  const shareKey = (now, i, name) => `share-inbox/${now}-${String(i).padStart(3, '0')}-${encodeURIComponent(String(name || 'file')).slice(0, 80)}`;

  // POST share-target: каждый файл формы (поле files) — во входящие, имя в заголовке x-name; затем в приложение.
  async function handleShare(request, cachesApi, now) {
    const go = (ok) => Response.redirect(new URL(`./?share=${ok ? 1 : 0}`, request.url).href, 303);
    try {
      const form = await request.formData();
      const files = form.getAll('files').filter((f) => f && typeof f === 'object' && typeof f.arrayBuffer === 'function');
      const cache = await cachesApi.open(SHARE_CACHE);
      let i = 0;
      for (const f of files) {
        const name = f.name || 'file';
        const headers = { 'x-name': encodeURIComponent(name), 'Content-Type': f.type || 'application/octet-stream' };
        await cache.put(new URL(shareKey(now, i++, name), request.url).href, new Response(f, { headers }));
      }
      return go(true);
    } catch {
      return go(false);
    }
  }

  root.SWLIB = { PREFIX, cacheKey, rangeResponse, pool, withRetry, planInstall, sha16, SHARE_CACHE, isSongFile, shareKey, handleShare };
})(typeof self !== 'undefined' ? self : globalThis);
