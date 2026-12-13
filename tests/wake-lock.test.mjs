import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepAwake } from '../app/js/ui/wake-lock.js';

function fakeEnv() {
  const listeners = {};
  const doc = {
    visibilityState: 'visible',
    addEventListener: (t, fn) => { (listeners[t] ??= []).push(fn); },
    fire: (t) => (listeners[t] ?? []).forEach((fn) => fn()),
  };
  const locks = [];
  const nav = {
    wakeLock: {
      request: async (type) => {
        assert.equal(type, 'screen');
        const ls = {};
        const lock = {
          released: false,
          addEventListener: (t, fn) => { ls[t] = fn; },
          release: async () => { lock.released = true; ls.release?.(); },
          systemRelease: () => { lock.released = true; ls.release?.(); }, // браузер снял запрет (вкладка в фоне)
        };
        locks.push(lock);
        return lock;
      },
    },
  };
  let pendingFn = null;
  const setTimer = (fn) => { pendingFn = fn; return 1; };
  const clearTimer = () => { pendingFn = null; };
  return { doc, nav, locks, setTimer, clearTimer, fireIdle: () => { const f = pendingFn; pendingFn = null; f?.(); } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('wake lock: берётся сразу при запуске', async () => {
  const e = fakeEnv();
  const w = keepAwake(e);
  await tick();
  assert.equal(e.locks.length, 1);
  assert.equal(w.active, true);
});

test('wake lock: после возврата из фона берётся заново', async () => {
  const e = fakeEnv();
  const w = keepAwake(e);
  await tick();
  e.doc.visibilityState = 'hidden';
  e.locks[0].systemRelease();
  assert.equal(w.active, false);
  e.doc.fire('visibilitychange'); // скрыта — не просим
  await tick();
  assert.equal(e.locks.length, 1);
  e.doc.visibilityState = 'visible';
  e.doc.fire('visibilitychange');
  await tick();
  assert.equal(e.locks.length, 2);
  assert.equal(w.active, true);
});

test('wake lock: 15 минут без касаний — отпускаем, касание — снова держим', async () => {
  const e = fakeEnv();
  const w = keepAwake(e);
  await tick();
  e.fireIdle();
  await tick();
  assert.equal(e.locks[0].released, true);
  assert.equal(w.active, false);
  e.doc.fire('pointerdown');
  await tick();
  assert.equal(e.locks.length, 2);
  assert.equal(w.active, true);
});

test('wake lock: повторные касания не плодят запросы', async () => {
  const e = fakeEnv();
  keepAwake(e);
  e.doc.fire('pointerdown'); e.doc.fire('keydown'); e.doc.fire('pointerdown');
  await tick();
  assert.equal(e.locks.length, 1);
});

test('wake lock: без поддержки или с отказом браузера — без ошибок', async () => {
  const e = fakeEnv();
  const w1 = keepAwake({ ...e, nav: {} });
  assert.equal(w1.supported, false);
  const w2 = keepAwake({ ...e, nav: { wakeLock: { request: async () => { throw new Error('NotAllowedError'); } } } });
  await tick();
  assert.equal(w2.active, false);
});
