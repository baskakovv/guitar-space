import test from 'node:test';
import assert from 'node:assert/strict';
import { verdictOf, showPhones, TARGET_NOTES, createStatTracker, runSoundcheck } from '../app/js/ui/soundcheck-logic.js';
import { createFakeMic } from '../app/js/audio/fake-mic.js';

test('итог: great — только 5 из 5, ноль ложных, эхо ≥ 15 дБ; наушников не предлагаем', () => {
  const v = verdictOf({ erleDb: 24, heard: 5, falseEvents: 0 });
  assert.equal(v.kind, 'great');
  assert.equal(v.ok, true);
  assert.match(v.headline, /Всё отлично — можно играть без наушников/);
  assert.equal(showPhones(v), false);
});
test('итог: сильное эхо — наушники (озвучка bad)', () => {
  for (const r of [{ erleDb: 6, heard: 2, falseEvents: 4 }, { erleDb: 20, heard: 5, falseEvents: 3 }]) {
    const v = verdictOf(r);
    assert.equal(v.kind, 'phones');
    assert.equal(v.line, 'bad');
    assert.match(v.headline, /Лучше играть в наушниках: в комнате сильное эхо/);
    assert.equal(showPhones(v), true);
  }
});
test('итог: одна лишняя нота за всю проверку — случайность, а не «эхо слышно»', () => {
  assert.equal(verdictOf({ erleDb: 25, heard: 5, falseEvents: 1 }).kind, 'great');
});
test('итог: «эхо ещё слышно» при 10–15 дБ или 2 ложных, даже при 5 из 5', () => {
  for (const r of [{ erleDb: 12, heard: 5, falseEvents: 0 }, { erleDb: 25, heard: 5, falseEvents: 2 }]) {
    const v = verdictOf(r);
    assert.equal(v.kind, 'partly', JSON.stringify(r));
    assert.equal(v.ok, false);
    assert.equal(v.line, 'partly');
    assert.match(v.headline, /Эхо ещё слышно/);
    assert.equal(showPhones(v), true);
  }
});
test('итог: 2 ноты и эхо 10–15 дБ — «ещё раз», а не «эхо слышно» (partly только при 5 из 5)', () => {
  for (const r of [{ erleDb: 12, heard: 2, falseEvents: 0 }, { erleDb: 25, heard: 4, falseEvents: 1 }]) {
    const v = verdictOf(r);
    assert.equal(v.kind, 'retry', JSON.stringify(r));
    assert.equal(v.line, 'retry');
    assert.equal(showPhones(v), true);
  }
});
test('итог: эхо не измерено — «не включилось, играйте в наушниках», даже при 5 из 5', () => {
  const v = verdictOf({ erleDb: null, heard: 5, falseEvents: 0 });
  assert.equal(v.kind, 'nomeasure');
  assert.equal(v.line, 'nomeasure');
  assert.match(v.headline, /Подавление эха не включилось — играйте в наушниках/);
  assert.equal(showPhones(v), true);
});
test('итог: эхо хорошее, но нот меньше 5 — повторить', () => {
  const v = verdictOf({ erleDb: 25, heard: 4, falseEvents: 0 });
  assert.equal(v.kind, 'retry');
  assert.equal(v.line, 'retry');
  assert.equal(showPhones(v), true);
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
test('счётчик: ERLE — медиана последних 2 с фазы «слушаю», после неё заморожен', () => {
  const st = createStatTracker({ isSpeaking: () => false });
  st.setPhase('listen');
  st.measure({ erleDb: -5, delayMs: 100 }, 0); // старое — вне окна
  for (const [t, e] of [[6.2, 10], [6.6, 20], [7.0, 18], [7.4, 19], [7.9, 30]]) st.measure({ erleDb: e, delayMs: 120 }, t);
  assert.equal(st.stat.erleDb, 19); // окно [5,9; 7,9]: 10, 20, 18, 19, 30 → медиана 19
  st.setPhase('play');
  st.measure({ erleDb: 3, delayMs: 121 }, 9);
  assert.equal(st.stat.erleDb, 19);
  assert.equal(st.stat.delayMs, 120);
});
test('счётчик: пять нот завершают фазу, шестая не считается', () => {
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

// ---- ход проверки с поддельными say/mic/synth и виртуальным временем ----
function harness({ notesAt = [], speechOnsetsAt = [], speechWindows = [], withApi = true, silent = false } = {}) {
  const log = [];
  let clock = 0, speaking = false, hint = null;
  const mic = createFakeMic();
  if (withApi) {
    mic.listening = (v) => log.push(`listening:${v}`);
    mic.expect = (fn) => { hint = fn; return () => { hint = null; log.push('expect:off'); }; };
    mic.aecState = () => ({ converged: true, erleDb: 22, delayMs: 140 });
  } else {
    mic.aec = { converged: true, erleDb: 18, delayMs: 130 };
  }
  const pending = [...notesAt.map((t) => ({ t, f: 330 })), ...speechOnsetsAt.map((t) => ({ t, f: 330, speech: true }))].sort((a, b) => a.t - b.t);
  const talk = () => speaking || speechWindows.some(([a, b]) => clock >= a && clock < b);
  const fire = () => { while (pending.length && pending[0].t <= clock) { const p = pending.shift(); mic.emitFreq(p.f); log.push(`onset@${p.t}${talk() ? ':speech' : ''}`); } };
  const wait = async (ms) => { clock += ms / 1000; fire(); };
  const sayTime = 3;
  const say = async (key) => {
    log.push(`say:${key}:start`);
    speaking = true;
    const end = clock + sayTime;
    while (clock < end) await wait(250);
    speaking = false;
    log.push(`say:${key}:done`);
  };
  const run = () => runSoundcheck({
    mic, say, silent, wait, now: () => clock, alive: () => true, isSpeaking: talk,
    whoosh: () => log.push('whoosh'), playOrchestra: () => log.push('orchestra'), playAccompaniment: () => log.push('accompaniment'),
    ui: { status() {}, progress() {}, paint() {} },
  });
  return { run, log, now: () => clock, hint: () => hint?.() ?? null };
}

test('ход: say дорассказал до «вжух»; listening(false) в фазе слушаю, listening(true) в фазе игры', async () => {
  const h = harness({ notesAt: [16, 17, 18, 19, 20] });
  const { stat } = await h.run();
  const L = h.log;
  const at = (s) => L.indexOf(s);
  assert.ok(at('say:listen:done') >= 0 && at('say:listen:done') < at('whoosh'), 'whoosh после say');
  assert.ok(at('listening:false') > at('say:listen:done') && at('listening:false') < at('whoosh') + 1, 'listening(false) в фазе listen');
  const iTrue = L.indexOf('listening:true');
  assert.ok(iTrue > at('whoosh') && iTrue < at('say:play:start'), 'listening(true) до фразы про струну, то есть в фазе игры');
  assert.ok(at('say:play:done') < at('accompaniment'));
  assert.equal(stat.heard, 5);
  assert.equal(stat.erleDb, 22);
  assert.equal(L.at(-1), 'listening:false', 'в конце никто не слушает: фильтр снова учится (listening(true) замораживает его)');
});
test('ход: ухо знает, что ждём первую струну, — только пока она нужна; после проверки подсказка снята', async () => {
  const h = harness({ notesAt: [16, 17, 18, 19, 20] }), seen = new Set();
  const iv = h.log.push.bind(h.log); h.log.push = (x) => { seen.add(`${/^onset/.test(x) ? 'игра' : x}:${h.hint()}`); return iv(x); };
  await h.run();
  assert.ok(seen.has('orchestra:null'), [...seen].join(' ')); assert.ok(seen.has('игра:64')); assert.ok(h.log.includes('expect:off'));
});
test('ход: онсеты во время речи Аккордия не считаются ни в одной фазе', async () => {
  // say(listen): 0–3 с; слушаю 3–11; say(play) 11–14; играет 14+
  const h = harness({ speechOnsetsAt: [1, 12], notesAt: [15, 15.5, 16, 16.5, 17] });
  const { stat } = await h.run();
  assert.equal(stat.falseEvents, 0, 'речь в обеих фазах не даёт ложных');
  assert.equal(stat.heard, 5, 'ноты во время речи не засчитаны, после речи — все пять');
});
test('ход: 4 из 5 нот — проверка идёт до конца окна и отдаёт 4', async () => {
  const h = harness({ notesAt: [15, 16, 17, 18] });
  const { stat } = await h.run();
  assert.equal(stat.heard, 4);
  assert.ok(h.now() >= 14 + 14 - 1, 'ждали окно целиком');
});
test('ход: без mic.listening/aecState — работает по mic.aec, ничего не падает', async () => {
  const h = harness({ withApi: false, notesAt: [15, 15.5, 16, 16.5, 17] });
  const { stat } = await h.run();
  assert.equal(stat.erleDb, 18);
  assert.equal(stat.heard, 5);
  assert.ok(!h.log.some((s) => s.startsWith('listening')));
});
test('ход: тихий режим не говорит и не играет', async () => {
  const h = harness({ silent: true });
  await h.run();
  assert.ok(!h.log.some((s) => s.startsWith('say') || s === 'whoosh' || s === 'orchestra' || s === 'accompaniment'));
});

test('ход: речь внутри фазы «слушаю» и внутри фазы игры — онсеты не считаются', async () => {
  // слушаю 3–11 с: речь 5–7; играет 14–28 с: речь 16–18
  const h = harness({ speechWindows: [[5, 7], [16, 18]], speechOnsetsAt: [5.5, 6.5, 16.5, 17], notesAt: [14.5, 15, 15.5, 18.5, 19, 19.5, 20] });
  const { stat } = await h.run();
  assert.equal(stat.falseEvents, 0, 'речь в фазе listen не даёт ложных');
  assert.equal(stat.heard, 5, 'ноты в речи (16.5, 17) не засчитаны; из остальных — пять');
  assert.ok(h.log.filter((x) => x.endsWith(':speech')).length >= 4, 'онсеты в речи действительно были');
});
