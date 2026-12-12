import test from 'node:test';
import assert from 'node:assert/strict';
import { requestPersist, installPersistOnGesture, storageText } from '../app/js/store/persist.js';

test('persist: просим один раз, на первом жесте', async () => {
  const L = {}; let calls = 0;
  const doc = { addEventListener: (t, f) => { (L[t] ??= []).push(f); }, removeEventListener: (t, f) => { L[t] = (L[t] ?? []).filter((x) => x !== f); } };
  const nav = { storage: { persist: async () => { calls++; return true; }, persisted: async () => false } };
  installPersistOnGesture(doc, nav);
  assert.equal(calls, 0, 'без жеста не просим');
  L.pointerdown[0](); L.keydown?.[0]?.();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 1);
  assert.equal((L.pointerdown ?? []).length, 0, 'слушатели сняты');
});
test('persist: нет API или ошибка — тихо false; уже постоянное — true без запроса', async () => {
  assert.equal(await requestPersist({}), false);
  assert.equal(await requestPersist({ storage: { persist: async () => { throw new Error('x'); } } }), false);
  let asked = 0;
  assert.equal(await requestPersist({ storage: { persisted: async () => true, persist: async () => { asked++; return true; } } }), true);
  assert.equal(asked, 0);
});
test('storageText: постоянное / может очиститься / неизвестно', async () => {
  assert.equal(await storageText({ storage: { persisted: async () => true } }), 'Хранилище: постоянное');
  assert.equal(await storageText({ storage: { persisted: async () => false } }), 'Хранилище: может очиститься');
  assert.match(await storageText({}), /неизвестно/);
});
