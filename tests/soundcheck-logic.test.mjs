import test from 'node:test';
import assert from 'node:assert/strict';
import { verdictOf, TARGET_NOTES, createStatTracker } from '../app/js/ui/soundcheck-logic.js';

test('итог: всё хорошо — играть без наушников', () => {
  const v = verdictOf({ erleDb: 24, heard: 5, falseEvents: 0, delayMs: 140 });
  assert.equal(v.kind, 'great');
  assert.equal(v.ok, true);
  assert.match(v.headline, /Всё отлично — можно играть без наушников/);
});
test('итог: сильное эхо — наушники', () => {
  for (const r of [{ erleDb: 6, heard: 2, falseEvents: 4 }, { erleDb: 20, heard: 5, falseEvents: 3 }]) {
    const v = verdictOf(r);
    assert.equal(v.kind, 'phones');
    assert.equal(v.ok, false);
    assert.match(v.headline, /Лучше играть в наушниках: в комнате сильное эхо/);
    assert.ok(v.advice.length > 10);
  }
});
test('итог: 4 из 5 нот — не «отлично» (нужно 5 из 5)', () => {
  const v = verdictOf({ erleDb: 25, heard: 4, falseEvents: 0 });
  assert.equal(v.kind, 'retry');
  assert.equal(v.ok, false);
});
test('итог: эхо не измерено — просим повторить, не хвалим', () => {
  const v = verdictOf({ erleDb: null, heard: 5, falseEvents: 0 });
  assert.equal(v.kind, 'retry');
});
test('TARGET_NOTES = 5', () => assert.equal(TARGET_NOTES, 5));

test('счётчик: онсеты во время речи Аккордия игнорируются в обеих фазах', () => {
  let speaking = false;
  const st = createStatTracker({ isSpeaking: () => speaking });
  st.setPhase('listen');
  st.onset({ freq: 200 });
  assert.equal(st.stat.falseEvents, 1);
  speaking = true;
  st.onset({ freq: 200 });
  assert.equal(st.stat.falseEvents, 1);
  speaking = false;
  st.setPhase('play');
  speaking = true;
  st.onset({ freq: 329.63 }); st.onset({ freq: 500 });
  assert.equal(st.stat.heard, 0);
  assert.equal(st.stat.falseEvents, 1);
  speaking = false;
  st.onset({ freq: 329.63 });
  assert.equal(st.stat.heard, 1);
  st.onset({ freq: 500 });
  assert.equal(st.stat.falseEvents, 2);
});
test('счётчик: ERLE замораживается после фазы «слушаю»', () => {
  const st = createStatTracker({ isSpeaking: () => false });
  st.setPhase('listen');
  st.measure({ erleDb: 18, delayMs: 120 });
  st.setPhase('play');
  st.measure({ erleDb: 3, delayMs: 121 });
  assert.equal(st.stat.erleDb, 18);
  assert.equal(st.stat.delayMs, 120);
});
test('счётчик: пять нот завершают фазу', () => {
  const st = createStatTracker({ isSpeaking: () => false });
  st.setPhase('play');
  let done = 0;
  st.onDone = () => done++;
  for (let i = 0; i < 5; i++) st.onset({ freq: 330 });
  assert.equal(st.stat.heard, 5);
  assert.equal(done, 1);
  st.onset({ freq: 330 });
  assert.equal(st.stat.heard, 5);
});
