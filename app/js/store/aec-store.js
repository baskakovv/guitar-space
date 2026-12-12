// Фильтр эхоподавления между запусками (IndexedDB): веса основного фильтра (~64 КБ) + задержка + ERLE.
// Снимок сам знает свою частоту/блок/длину; ворклет примет его, только если они совпадают. Ключ — частота дискретизации.
// Ошибки IndexedDB (приватный режим, квота, нет поддержки) не мешают: просто учимся заново.
const DB = 'akkordiy-aec', VERSION = 1, STORE = 'filters';

export const aecKey = (sampleRate) => `sr:${Math.round(Number(sampleRate) || 0)}`;

/** createAecStore(idb = indexedDB) → {load(key) → снимок|null, save(key, снимок) → bool, clear(key) → bool}. */
export function createAecStore(idb = globalThis.indexedDB) {
  let dbp = null;
  function open() {
    if (!idb) return Promise.reject(new Error('IndexedDB недоступна'));
    dbp ??= new Promise((resolve, reject) => {
      let r;
      try { r = idb.open(DB, VERSION); } catch (e) { reject(e); return; }
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('IndexedDB: не открылась'));
      r.onblocked = () => reject(new Error('IndexedDB: занята'));
    }).catch((e) => { dbp = null; throw e; });
    return dbp;
  }
  function run(mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      let value;
      req.onsuccess = () => { value = req.result; };
      req.onerror = () => reject(req.error ?? new Error('IndexedDB: ошибка запроса'));
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB: транзакция прервана'));
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB: ошибка транзакции'));
    }));
  }
  return {
    async load(key) {
      try {
        const v = await run('readonly', (s) => s.get(key));
        return v && typeof v === 'object' ? v : null;
      } catch { return null; }
    },
    async save(key, state) {
      try { await run('readwrite', (s) => s.put(state, key)); return true; } catch { return false; }
    },
    async clear(key) {
      try { await run('readwrite', (s) => s.delete(key)); return true; } catch { return false; }
    },
  };
}
