// Папин песенник: песни из файлов Guitar Pro / MIDI на этом планшете (IndexedDB, отдельная база).
// Запись: { ...песня движка, model (нейтральная модель файла — для правки), fileHash, addedAt }.
import { isQuotaError } from './album.js';

const DB = 'akkordiy-songbook';
const VERSION = 1;
const STORE = 'songs';
const APP = 'akkordiy-songbook';

export class SongbookError extends Error {
  constructor(message, { quota = false, cause } = {}) { super(message, { cause }); this.name = 'SongbookError'; this.quota = quota; }
}

const wrap = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error ?? new Error('IndexedDB')); });
const light = ({ id, title, dateISO, onShelf, isNew, source }) => ({ id, title, dateISO, onShelf: Boolean(onShelf), isNew: Boolean(isNew), source });

/** createSongbook(idb = indexedDB): idb подменяется в тестах. */
export function createSongbook(idb = globalThis.indexedDB) {
  let dbP = null;
  const open = () => {
    if (!idb) return Promise.reject(new SongbookError('Песенник недоступен в этом браузере'));
    return (dbP ??= new Promise((resolve, reject) => {
      const r = idb.open(DB, VERSION);
      let stale = false;
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = () => {
        const db = r.result;
        if (stale) { try { db.close(); } catch { /* ignore */ } return; }
        db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } dbP = null; };
        db.onclose = () => { dbP = null; };
        resolve(db);
      };
      r.onblocked = () => { stale = true; dbP = null; reject(new SongbookError('Песенник занят другой вкладкой: закройте её и попробуйте ещё раз')); };
      r.onerror = () => { dbP = null; reject(r.error ?? new Error('IndexedDB')); };
    }));
  };
  const mapErr = (e) => (isQuotaError(e) ? new SongbookError('На планшете не хватает места для песенника', { quota: true, cause: e }) : e);
  /** Запись считается сделанной, когда транзакция зафиксирована: квота приходит abort-ом при коммите. */
  async function write(run) {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    const committed = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('транзакция прервана'));
      tx.onerror = () => reject(tx.error ?? new Error('ошибка транзакции'));
    });
    committed.catch(() => {});
    try {
      const [res] = await Promise.all([run(tx.objectStore(STORE)), committed]);
      return res;
    } catch (e) { throw mapErr(e); }
  }
  const read = async (run) => { const db = await open(); return wrap(run(db.transaction(STORE, 'readonly').objectStore(STORE))); };
  const patch = (id, fields) => write((s) => wrap(s.get(id)).then((row) => (row ? wrap(s.put({ ...row, ...fields })) : undefined)).then(() => undefined));
  const all = () => read((s) => s.getAll());

  return {
    put: (rec) => write((s) => wrap(s.put({ ...rec, addedAt: rec.addedAt ?? Date.now() }))),
    async get(id) { return (await read((s) => s.get(id))) ?? null; },
    /** Лёгкие строки (без модели и тактов), новые сверху. */
    async list() { return (await all()).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).map(light); },
    remove: (id) => write((s) => wrap(s.delete(id)).then(() => undefined)),
    setShelf: (id, on) => patch(id, { onShelf: Boolean(on) }),
    markSeen: (id) => patch(id, { isNew: false }),
    async exportAll() { return JSON.stringify({ app: APP, v: 1, songs: await all() }); },
    /** Добавляет и заменяет по id. → число песен. */
    async importAll(json) {
      let data;
      try { data = JSON.parse(json); } catch { data = null; }
      if (!data || data.app !== APP || !Array.isArray(data.songs) || data.songs.some((x) => typeof x?.id !== 'string')) throw new SongbookError('Это не файл песенника');
      await write((s) => Promise.all(data.songs.map((x) => wrap(s.put(x)))));
      return data.songs.length;
    },
  };
}

/** Песенник приложения: базу открывает при первом обращении. */
let shared = null;
export const songbook = () => (shared ??= createSongbook(globalThis.indexedDB));
