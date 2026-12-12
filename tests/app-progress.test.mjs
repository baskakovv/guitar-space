import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProgress } from '../app/js/store/app-progress.js';
import { completeLesson } from '../app/js/store/progress.js';

const fakeStorage = (init = {}, failSet = false) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem(k, v) { if (failSet) throw new Error('QuotaExceededError'); m.set(k, v); }, m };
};
const quiet = (fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };

test('update сразу сохраняет', () => {
  const st = fakeStorage();
  const p = makeProgress(st);
  p.update((s) => completeLesson(s, 'K1', 3, '2026-12-14'));
  assert.equal(JSON.parse(st.m.get('akkordiy:progress')).done.K1.stars, 3);
  assert.equal(makeProgress(st).get().done.K1.stars, 3);
});

test('ошибка квоты: состояние в памяти сохраняется, не падаем', () => {
  const p = makeProgress(fakeStorage({}, true));
  quiet(() => p.update((s) => completeLesson(s, 'K1', 2, '2026-12-14')));
  assert.equal(p.get().done.K1.stars, 2);
});

test('fn бросает: состояние прежнее, ничего не пишется', () => {
  const st = fakeStorage();
  const p = makeProgress(st);
  const before = p.get();
  quiet(() => p.update(() => { throw new Error('boom'); }));
  assert.equal(p.get(), before);
  assert.equal(st.m.size, 0);
});
