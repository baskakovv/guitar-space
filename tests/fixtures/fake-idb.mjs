// Крошечная подделка IndexedDB для тестов альбома и песенника: open/upgrade, стор по keyPath 'id', add (автоинкремент)/put/getAll/get/delete.
// Транзакции фиксируются отдельным шагом: tx.oncomplete после успеха, tx.onabort при ошибке фиксации (как в настоящей IDB).
// opts.failAdd — запрос add падает сразу; opts.commitFail — запросы успешны, а фиксация транзакции прерывается (QuotaExceededError).
export function fakeIndexedDB({ failAdd = null, commitFail = null, blockFirst = false } = {}) {
  let blockNext = blockFirst;
  const dbs = new Map(); // name -> {version, stores: Map(name -> {rows: Map, next})}
  const later = (fn) => setTimeout(fn, 0);
  const req = (tx, run) => {
    const r = { onsuccess: null, onerror: null, result: undefined, error: null };
    later(() => {
      try { r.result = run(); r.onsuccess?.({ target: r }); } catch (e) { r.error = e; tx.error = e; r.onerror?.({ target: r }); tx.abort(); }
    });
    return r;
  };
  return {
    opened: [],
    touched: [], // имена сторов, к которым обращались (проверка «список не читает модели»)
    open(name, version = 1) {
      this.opened.push([name, version]);
      const root = this;
      const r = { onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null, result: null, error: null };
      const blocked = blockNext; blockNext = false;
      if (blocked) later(() => r.onblocked?.({ target: r }));
      later(() => { if (blocked) { /* успех приходит позже блокировки */ }
        let rec = dbs.get(name);
        const upgrade = !rec || rec.version < version;
        if (!rec) { rec = { version, stores: new Map() }; dbs.set(name, rec); }
        const db = {
          objectStoreNames: { contains: (n) => rec.stores.has(n) },
          createObjectStore(n) { rec.stores.set(n, { rows: new Map(), next: 1 }); return {}; },
          closed: 0, close() { db.closed++; }, onversionchange: null, onclose: null,
          transaction(names) {
            const first = Array.isArray(names) ? names[0] : names;
            const tx = { oncomplete: null, onerror: null, onabort: null, error: null, aborted: false, pending: 0 };
            tx.abort = () => { if (tx.aborted) return; tx.aborted = true; later(() => tx.onabort?.({ target: tx })); };
            const commitSoon = () => later(() => later(() => {
              if (tx.aborted) return;
              if (commitFail && tx.wrote) { tx.error = commitFail; tx.aborted = true; tx.onabort?.({ target: tx }); return; }
              tx.oncomplete?.({ target: tx });
            }));
            tx.objectStore = (n = first) => { const st = rec.stores.get(n); root.touched.push(n); return {
              add: (v) => { const r = req(tx, () => { if (failAdd) throw failAdd; const id = st.next++; st.rows.set(id, { ...v, id }); tx.wrote = true; return id; }); commitSoon(); return r; },
              put: (v) => { const r = req(tx, () => { if (failAdd) throw failAdd; st.rows.set(v.id, { ...v }); tx.wrote = true; return v.id; }); commitSoon(); return r; },
              getAll: () => { const r = req(tx, () => [...st.rows.values()].map((x) => ({ ...x }))); commitSoon(); return r; },
              get: (id) => { const r = req(tx, () => (st.rows.has(id) ? { ...st.rows.get(id) } : undefined)); commitSoon(); return r; },
              delete: (id) => { const r = req(tx, () => { st.rows.delete(id); tx.wrote = true; }); commitSoon(); return r; },
            }; };
            return tx;
          },
        };
        r.result = db; this.lastDb = db;
        if (upgrade) { rec.version = version; r.onupgradeneeded?.({ target: r }); }
        r.onsuccess?.({ target: r });
      });
      return r;
    },
  };
}
