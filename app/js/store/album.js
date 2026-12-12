// «Космический альбом»: записи в IndexedDB `akkordiy`, хранилище `album`. Прогресс живёт в localStorage, поэтому чужих хранилищ нет;
// версия базы 2 (на будущее: при смене схемы поднимать и сохранять существующие хранилища).
const DB = 'akkordiy', STORE = 'album', VERSION = 2;

export class AlbumError extends Error {
  constructor(msg, extra = {}) { super(msg); this.name = 'AlbumError'; Object.assign(this, extra); }
}
/** Хранилище переполнено (браузер отказал по квоте). */
export const isQuotaError = (e) => Boolean(e && (e.quota === true || e.name === 'QuotaExceededError' || e.code === 22));

const wrap = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error ?? new Error('IndexedDB')); });

/** createAlbum(idb = indexedDB): idb подменяется в тестах. */
export function createAlbum(idb = globalThis.indexedDB) {
  let dbP = null;
  const open = () => {
    if (!idb) return Promise.reject(new AlbumError('Космический альбом недоступен в этом браузере'));
    return (dbP ??= new Promise((resolve, reject) => {
      const r = idb.open(DB, VERSION);
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { dbP = null; reject(r.error ?? new Error('IndexedDB')); };
    }));
  };
  const store = async (mode) => (await open()).transaction(STORE, mode);
  return {
    async add({ blob, title, lessonId, dateISO, seconds }) {
      const tx = await store('readwrite');
      try {
        return await wrap(tx.objectStore(STORE).add({ blob, title, lessonId, dateISO, seconds, mime: blob?.type ?? '' }));
      } catch (e) {
        throw isQuotaError(e) ? new AlbumError('В альбоме не хватает места', { quota: true, cause: e }) : e;
      }
    },
    /** Записи без самого звука, новые сверху. */
    async list() {
      const rows = await wrap((await store('readonly')).objectStore(STORE).getAll());
      return rows.map(({ id, title, lessonId, dateISO, seconds }) => ({ id, title, lessonId, dateISO, seconds })).sort((a, b) => b.id - a.id);
    },
    async get(id) {
      const row = await wrap((await store('readonly')).objectStore(STORE).get(id));
      if (!row) throw new AlbumError(`нет записи ${id}`);
      return row.blob;
    },
    async remove(id) { await wrap((await store('readwrite')).objectStore(STORE).delete(id)); },
  };
}

/** Общий альбом приложения: базу открывает при первом обращении (indexedDB читается тогда же). */
let shared = null;
const lazy = (name) => (...a) => (shared ??= createAlbum(globalThis.indexedDB))[name](...a);
export const album = { add: lazy('add'), list: lazy('list'), get: lazy('get'), remove: lazy('remove') };
