// Запись выступления: обёртка над MediaRecorder — без потока молчит, короткое не отдаёт, отмена не сохраняет, ошибки не летят наружу.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPerfRecorder } from '../app/js/steps/perf-recorder.js';

function fakeRecorderClass({ throwOnCreate = false } = {}) {
  const made = [];
  class FakeRec {
    static isTypeSupported() { return true; }
    constructor(stream, opts) {
      if (throwOnCreate) throw new Error('нет рекордера');
      this.stream = stream; this.opts = opts; this.state = 'inactive'; this.stopped = 0;
      made.push(this);
    }
    start() { this.state = 'recording'; }
    stop() {
      this.stopped++; this.state = 'inactive';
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
