// «Космический альбом»: записи в IndexedDB `akkordiy`, хранилище `album`. Прогресс живёт в localStorage, поэтому чужих хранилищ нет;
// версия базы 2 (на будущее: при смене схемы поднимать и сохранять существующие хранилища).
const DB = 'akkordiy', STORE = 'album', VERSION = 2;

export class AlbumError extends Error {
  constructor(msg, extra = {}) { super(msg); this.name = 'AlbumError'; Object.assign(this, extra); }
}
/** Хранилище переполнено (браузер отказал по квоте). */
export const isQuotaError = (e) => Boolean(e && (e.quota === true || e.name === 'QuotaExceededError' || e.code === 22));

const wrap = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error ?? new Error('IndexedDB')); });

const EXTRA = ['kind', 'stars', 'level', 'tempo'];
/** Только известные дополнительные поля и только заданные: у старых записей ключей нет вовсе. */
const pickExtra = (o) => Object.fromEntries(EXTRA.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** createAlbum(idb = indexedDB): idb подменяется в тестах. */
export function createAlbum(idb = globalThis.indexedDB) {
  let dbP = null;
  const open = () => {
    if (!idb) return Promise.reject(new AlbumError('Космический альбом недоступен в этом браузере'));
    return (dbP ??= new Promise((resolve, reject) => {
      const r = idb.open(DB, VERSION);
      let stale = false; // после onblocked запрос может всё же удаться позже: такое соединение закрываем, оно никому не нужно
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }); };
      r.onsuccess = () => {
        const db = r.result;
        if (stale) { try { db.close(); } catch { /* ignore */ } return; }
        // другая вкладка меняет версию или браузер закрыл базу: забываем соединение, следующий вызов откроет заново
        db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } dbP = null; };
        db.onclose = () => { dbP = null; };
        resolve(db);
      };
      r.onblocked = () => { stale = true; dbP = null; reject(new AlbumError('Альбом занят другой вкладкой: закрой её и попробуй ещё раз')); };
      r.onerror = () => { dbP = null; reject(r.error ?? new Error('IndexedDB')); };
    }));
  };
  const mapErr = (e) => (isQuotaError(e) ? new AlbumError('В альбоме не хватает места', { quota: true, cause: e }) : e);
  /** Запись и удаление считаются сделанными только когда транзакция зафиксирована: квота приходит abort-ом при коммите. */
  async function write(run) {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    const committed = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('транзакция прервана'));
      tx.onerror = () => reject(tx.error ?? new Error('ошибка транзакции'));
    });
    committed.catch(() => {}); // ошибку заберёт Promise.all ниже
    try {
      const [res] = await Promise.all([run(tx.objectStore(STORE)), committed]);
      return res;
    } catch (e) { throw mapErr(e); }
  }
  const read = async (run) => { const db = await open(); return wrap(run(db.transaction(STORE, 'readonly').objectStore(STORE))); };
  return {
    /** Выступление (kind 'perf') ещё хранит звёзды, уровень и темп; у обычной записи этих полей нет. */
    add: ({ blob, title, lessonId, dateISO, seconds, ...extra }) => write((s) => wrap(s.add({ blob, title, lessonId, dateISO, seconds, mime: blob?.type ?? '', ...pickExtra(extra) }))),
    /** Записи без самого звука, новые сверху. */
    async list() {
      const rows = await read((s) => s.getAll());
      return rows.map(({ id, title, lessonId, dateISO, seconds, ...rest }) => ({ id, title, lessonId, dateISO, seconds, ...pickExtra(rest) })).sort((a, b) => b.id - a.id);
    },
    async get(id) {
      const row = await read((s) => s.get(id));
      if (!row) throw new AlbumError(`нет записи ${id}`);
      return row.blob;
    },
    remove: (id) => write((s) => wrap(s.delete(id)).then(() => undefined)),
  };
}

/** Общий альбом приложения: базу открывает при первом обращении (indexedDB читается тогда же). */
let shared = null;
const lazy = (name) => (...a) => (shared ??= createAlbum(globalThis.indexedDB))[name](...a);
export const album = { add: lazy('add'), list: lazy('list'), get: lazy('get'), remove: lazy('remove') };
