// Крошечная подделка IndexedDB для тестов альбома: open/upgrade, один keyPath-автоинкремент стор, add/getAll/get/delete.
// opts.failAdd — ошибка при add (например QuotaExceededError).
export function fakeIndexedDB({ failAdd = null } = {}) {
  const dbs = new Map(); // name -> {version, stores: Map(name -> {rows: Map, next})}
  const later = (fn) => Promise.resolve().then(fn);
  const req = (run) => {
    const r = { onsuccess: null, onerror: null, result: undefined, error: null };
    later(() => { try { r.result = run(); r.onsuccess?.({ target: r }); } catch (e) { r.error = e; r.onerror?.({ target: r }); } });
    return r;
  };
  return {
    opened: [],
    open(name, version = 1) {
      this.opened.push([name, version]);
      const r = { onsuccess: null, onerror: null, onupgradeneeded: null, result: null, error: null };
      later(() => {
        let rec = dbs.get(name);
        const upgrade = !rec || rec.version < version;
        if (!rec) { rec = { version, stores: new Map() }; dbs.set(name, rec); }
        const db = {
          objectStoreNames: { contains: (n) => rec.stores.has(n) },
          createObjectStore(n) { rec.stores.set(n, { rows: new Map(), next: 1 }); return {}; },
          close() {},
          transaction(n) {
            const st = rec.stores.get(n);
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
            tx.objectStore = () => ({
              add: (v) => req(() => { if (failAdd) { tx.error = failAdd; later(() => tx.onerror?.({ target: tx })); throw failAdd; } const id = st.next++; st.rows.set(id, { ...v, id }); later(() => tx.oncomplete?.()); return id; }),
              getAll: () => req(() => [...st.rows.values()].map((x) => ({ ...x }))),
              get: (id) => req(() => (st.rows.has(id) ? { ...st.rows.get(id) } : undefined)),
              delete: (id) => req(() => { st.rows.delete(id); later(() => tx.oncomplete?.()); }),
            });
            return tx;
          },
        };
        r.result = db;
        if (upgrade) { rec.version = version; r.onupgradeneeded?.({ target: r }); }
        r.onsuccess?.({ target: r });
      });
      return r;
    },
  };
}
