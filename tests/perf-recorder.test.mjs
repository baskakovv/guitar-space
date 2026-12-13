// Запись выступления: обёртка над MediaRecorder — без потока молчит, короткое не отдаёт, отмена не сохраняет, ошибки не летят наружу.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPerfRecorder, startPerfTake } from '../app/js/steps/perf-recorder.js';

function fakeRecorderClass({ throwOnCreate = false, silentStop = false } = {}) {
  const made = [];
  class FakeRec {
    static isTypeSupported() { return true; }
    constructor(stream, opts) {
      if (throwOnCreate) throw new Error('нет рекордера');
      this.stream = stream; this.opts = opts; this.state = 'inactive'; this.stopped = 0;
      made.push(this);
    }
    start(slice) { this.state = 'recording'; this.slice = slice; }
    stop() {
      this.stopped++; this.state = 'inactive';
      if (silentStop) return; // у части Android onstop не приходит вовсе
      queueMicrotask(() => { this.ondataavailable?.({ data: new Blob(['звук'], { type: 'audio/webm' }) }); this.onstop?.(); });
    }
  }
  return { FakeRec, made };
}
const clock = () => { let t = 0; return { now: () => t, set: (v) => { t = v; } }; };

test('без потока или без MediaRecorder: ok=false, stop() → null', async () => {
  const r = createPerfRecorder({ stream: null, MediaRecorderCtor: fakeRecorderClass().FakeRec });
  assert.equal(r.ok, false);
  r.start();
  assert.equal(await r.stop(), null);
  const r2 = createPerfRecorder({ stream: {}, MediaRecorderCtor: undefined });
  assert.equal(r2.ok, false);
  assert.equal(await r2.stop(), null);
});

test('5 секунд записи → blob и seconds: 5', async () => {
  const c = clock(), { FakeRec, made } = fakeRecorderClass();
  const r = createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec, now: c.now });
  assert.equal(r.ok, true);
  r.start();
  c.set(5000);
  const take = await r.stop();
  assert.equal(take.seconds, 5);
  assert.ok(take.blob.size > 0);
  assert.equal(made[0].stopped, 1);
});

test('меньше секунды → null', async () => {
  const c = clock(), { FakeRec } = fakeRecorderClass();
  const r = createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec, now: c.now });
  r.start(); c.set(500);
  assert.equal(await r.stop(), null);
});

test('cancel() останавливает рекордер, stop() после него → null', async () => {
  const c = clock(), { FakeRec, made } = fakeRecorderClass();
  const r = createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec, now: c.now });
  r.start(); c.set(8000);
  r.cancel();
  assert.equal(made[0].stopped, 1);
  assert.equal(await r.stop(), null);
});

test('конструктор бросает: start() не бросает, stop() → null', async () => {
  const { FakeRec } = fakeRecorderClass({ throwOnCreate: true });
  const r = createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec });
  assert.equal(r.ok, true);
  const warn = console.warn; console.warn = () => {};
  try {
    assert.doesNotThrow(() => r.start());
    assert.equal(await r.stop(), null);
  } finally { console.warn = warn; }
});

test('пишет кусками по секунде (timeslice), чтобы звук не терялся без onstop', () => {
  const { FakeRec, made } = fakeRecorderClass();
  createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec }).start();
  assert.equal(made[0].slice, 1000);
});
test('onstop не пришёл: stop() возвращается по сторожку с накопленными кусками', async () => {
  const c = clock(), { FakeRec, made } = fakeRecorderClass({ silentStop: true });
  const r = createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec, now: c.now, stopWatchdogMs: 30 });
  r.start(); c.set(4000);
  made[0].ondataavailable({ data: new Blob(['кусок'], { type: 'audio/webm' }) });
  const t0 = Date.now();
  const take = await r.stop();
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(take.seconds, 4);
  assert.ok(take.blob.size > 0);
});
test('onstop не пришёл и кусков нет: stop() → null, а не вечное ожидание', async () => {
  const c = clock(), { FakeRec } = fakeRecorderClass({ silentStop: true });
  const r = createPerfRecorder({ stream: {}, MediaRecorderCtor: FakeRec, now: c.now, stopWatchdogMs: 30 });
  r.start(); c.set(4000);
  assert.equal(await r.stop(), null);
});

// запись выступления на время прогона: отмена шага (🏠, «◀ Назад», «🔁 Ещё раз» плеера) гасит рекордер и отпускает поток
function fakeCancel() { const fns = []; return { onCancel: (fn) => fns.push(fn), fire: () => fns.forEach((f) => f()) }; }
test('startPerfTake: отмена шага во время записи — рекордер остановлен, поток отпущен, finish() → null', async () => {
  const { FakeRec, made } = fakeRecorderClass(), c = fakeCancel();
  let released = 0;
  const take = startPerfTake({ source: { stream: {}, release: () => released++ }, onCancel: c.onCancel, create: (o) => createPerfRecorder({ ...o, MediaRecorderCtor: FakeRec }) });
  assert.equal(made[0].state, 'recording');
  c.fire();
  assert.equal(made[0].stopped, 1);
  assert.equal(released, 1);
  assert.equal(await take.finish(true), null);
  assert.equal(released, 1); // поток отпускается один раз
});
test('startPerfTake: обычный конец — finish(true) отдаёт запись и отпускает поток; отмена после этого ничего не делает', async () => {
  const cl = clock(), { FakeRec, made } = fakeRecorderClass(), c = fakeCancel();
  let released = 0;
  const take = startPerfTake({ source: { stream: {}, release: () => released++ }, onCancel: c.onCancel, create: (o) => createPerfRecorder({ ...o, MediaRecorderCtor: FakeRec, now: cl.now }) });
  cl.set(6000);
  const t = await take.finish(true);
  assert.equal(t.seconds, 6);
  assert.equal(released, 1);
  c.fire();
  assert.equal(made[0].stopped, 1);
  assert.equal(released, 1);
});
test('startPerfTake: finish(false) — выступление прервано, запись выброшена', async () => {
  const { FakeRec, made } = fakeRecorderClass(), c = fakeCancel();
  let released = 0;
  const take = startPerfTake({ source: { stream: {}, release: () => released++ }, onCancel: c.onCancel, create: (o) => createPerfRecorder({ ...o, MediaRecorderCtor: FakeRec }) });
  assert.equal(await take.finish(false), null);
  assert.equal(made[0].stopped, 1);
  assert.equal(released, 1);
});
test('startPerfTake: без источника (нет микрофона) — ok=false, finish() → null', async () => {
  const take = startPerfTake({ source: null, onCancel: () => {} });
  assert.equal(take.ok, false);
  assert.equal(await take.finish(true), null);
});
