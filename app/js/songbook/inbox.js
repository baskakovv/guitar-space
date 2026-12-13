// Песенник: входящие файлы «Поделиться → Аккордий». Их кладёт service worker в кэш share-inbox (см. sw-lib.js handleShare).
const SHARE_CACHE = 'share-inbox';
const SONG_FILE = /\.(gp[345x]?|mid|midi|xml|musicxml|mxl)$/i;
const nameOf = (res) => { try { return decodeURIComponent(res?.headers.get('x-name') ?? '') || 'файл'; } catch { return 'файл'; } };

/** → [{ key, name, ok }] в порядке поступления; ok — похоже на файл песни. */
export async function listInbox(cachesApi = globalThis.caches) {
  if (!cachesApi) return [];
  const cache = await cachesApi.open(SHARE_CACHE);
  const out = [];
  for (const req of await cache.keys()) {
    const name = nameOf(await cache.match(req));
    out.push({ key: req.url, name, ok: SONG_FILE.test(name) });
  }
  return out;
}
/** Байты входящего файла. */
export async function readInbox(key, cachesApi = globalThis.caches) {
  const res = await (await cachesApi.open(SHARE_CACHE)).match(key);
  if (!res) throw new Error('Файла уже нет во входящих');
  return new Uint8Array(await res.arrayBuffer());
}
export async function dropInbox(key, cachesApi = globalThis.caches) {
  await (await cachesApi.open(SHARE_CACHE)).delete(key);
}
