// Task 7b, раунд правок 1: снимок фильтра эхоподавления в IndexedDB (обёртка; сама логика восстановления — в mic.test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAecStore, aecKey } from '../app/js/store/aec-store.js';

/** Минимальная IndexedDB в памяти: open / transaction / objectStore.get|put|delete, события как у браузера. */
function fakeIdb({ failOpen = false } = {}) {
  const data = new Map();
  let opened = 0;
  const later = (f) => setTimeout(f, 0);
  const db = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = {};
      const req = (fn) => { const r = {}; later(() => { r.result = fn(); r.onsuccess?.(); later(() => tx.oncomplete?.()); }); return r; };
      tx.objectStore = () => ({
        get: (k) => req(() => structuredClone(data.get(k))),
        put: (v, k) => req(() => { data.set(k, structuredClone(v)); return k; }),
        delete: (k) => req(() => { data.delete(k); }),
      });
      return tx;
    },
  };
  return {
    data,
    get opened() { return opened; },
    open() {
      opened++;
      const r = {};
      later(() => { if (failOpen) { r.error = new Error('нет'); r.onerror?.(); } else { r.result = db; r.onsuccess?.(); } });
      return r;
    },
  };
}

test('aec-store: save → load по ключу частоты; clear; одна база на все запросы', async () => {
  const idb = fakeIdb();
  const st = createAecStore(idb);
  const snap = { v: 1, sampleRate: 48000, W: new Float32Array([1, 2, 3]), dref: 10 };
  assert.equal(aecKey(48000), 'sr:48000');
  assert.equal(aecKey(44100.4), 'sr:44100');
  assert.equal(await st.load(aecKey(48000)), null);
  assert.equal(await st.save(aecKey(48000), snap), true);
  const back = await st.load(aecKey(48000));
  assert.deepEqual(Array.from(back.W), [1, 2, 3]);
  assert.equal(await st.load(aecKey(44100)), null);
  assert.equal(await st.clear(aecKey(48000)), true);
  assert.equal(await st.load(aecKey(48000)), null);
  assert.equal(idb.opened, 1);
});

test('aec-store: нет IndexedDB или она не открылась — load null, save false, без исключений; потом пробует снова', async () => {
  const none = createAecStore(null);
  assert.equal(await none.load('sr:48000'), null);
  assert.equal(await none.save('sr:48000', {}), false);
  const bad = fakeIdb({ failOpen: true });
  const st = createAecStore(bad);
  assert.equal(await st.load('sr:48000'), null);
  assert.equal(await st.save('sr:48000', {}), false);
  assert.equal(bad.opened, 2, 'неудачное открытие не запоминается');
});
