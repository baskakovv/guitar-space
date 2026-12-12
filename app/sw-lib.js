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

  root.SWLIB = { PREFIX, cacheKey, rangeResponse, pool };
})(typeof self !== 'undefined' ? self : globalThis);
