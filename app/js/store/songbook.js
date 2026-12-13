// Папин песенник: песни из файлов Guitar Pro / MIDI на этом планшете (IndexedDB, отдельная база).
// Стор songs: { ...песня движка, fileHash, addedAt } — его читают полка Фёдора и список.
// Стор models: { id, model } — нейтральная модель файла (бывает мегабайты), нужна только папе для правки и экспорта.
import { isQuotaError } from './album.js';

const DB = 'akkordiy-songbook';
const VERSION = 1;
const STORE = 'songs';
const MODELS = 'models';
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
      r.onupgradeneeded = () => { const db = r.result; for (const n of [STORE, MODELS]) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); };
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
  async function write(run, stores = [STORE, MODELS]) {
    const db = await open();
    const tx = db.transaction(stores, 'readwrite');
    const committed = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('транзакция прервана'));
      tx.onerror = () => reject(tx.error ?? new Error('ошибка транзакции'));
    });
    committed.catch(() => {});
    try {
      const [res] = await Promise.all([run(tx), committed]);
      return res;
    } catch (e) { throw mapErr(e); }
  }
  const read = async (name, run) => { const db = await open(); return wrap(run(db.transaction(name, 'readonly').objectStore(name))); };
  const putBoth = (tx, rec) => {
    const { model, ...song } = rec;
    const ps = [wrap(tx.objectStore(STORE).put({ ...song, addedAt: rec.addedAt ?? Date.now() }))];
    if (model !== undefined) ps.push(wrap(tx.objectStore(MODELS).put({ id: rec.id, model })));
    return Promise.all(ps);
  };
  const patch = (id, fields) => write((tx) => { const s = tx.objectStore(STORE); return wrap(s.get(id)).then((row) => (row ? wrap(s.put({ ...row, ...fields })) : undefined)).then(() => undefined); }, [STORE]);
  const all = () => read(STORE, (s) => s.getAll());

  return {
    /** rec — песня с model (модель уходит в свой стор). */
    put: (rec) => write((tx) => putBoth(tx, rec)),
    /** Песня без модели файла (её хватает для игры). */
    async get(id) { return (await read(STORE, (s) => s.get(id))) ?? null; },
    /** Модель файла — только для правки у папы. */
    async getModel(id) { return (await read(MODELS, (s) => s.get(id)))?.model ?? null; },
    /** Лёгкие строки (без модели и тактов), новые сверху. */
    async list() { return (await all()).sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0)).map(light); },
    remove: (id) => write((tx) => Promise.all([wrap(tx.objectStore(STORE).delete(id)), wrap(tx.objectStore(MODELS).delete(id))]).then(() => undefined)),
    setShelf: (id, on) => patch(id, { onShelf: Boolean(on) }),
    markSeen: (id) => patch(id, { isNew: false }),
    async exportAll() {
      const [songs, models] = await Promise.all([all(), read(MODELS, (s) => s.getAll())]);
      const byId = new Map(models.map((m) => [m.id, m.model]));
      return JSON.stringify({ app: APP, v: 1, songs: songs.map((x) => ({ ...x, model: byId.get(x.id) ?? null })) });
    },
    /** Добавляет и заменяет по id. → число песен. Принимаются только песни песенника (id «custom:…»). */
    async importAll(json) {
      let data;
      try { data = JSON.parse(json); } catch { data = null; }
      const ok = data && data.app === APP && Array.isArray(data.songs) && data.songs.every((x) => typeof x?.id === 'string' && x.id.startsWith('custom:') && x.bars && typeof x.bars === 'object');
      if (!ok) throw new SongbookError('Это не файл песенника');
      await write((tx) => Promise.all(data.songs.map((x) => putBoth(tx, x))));
      return data.songs.length;
    },
  };
}

/** Песенник приложения: базу открывает при первом обращении. */
let shared = null;
export const songbook = () => (shared ??= createSongbook(globalThis.indexedDB));
