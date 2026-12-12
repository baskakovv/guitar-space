// Task 7b: своё эхоподавление — ядро и ворклет. Синтетика из fixtures/aec-signals.mjs; где речь о долях — 10 seed.
// Сценарии «ребёнок + приложение» через mic.js — в aec-play.test.mjs и aec-echo.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAec, AEC_BLOCK } from '../app/js/core/aec.js';
import { estimateDelay } from '../app/js/core/delay-est.js';
import { createRealFFT } from '../app/js/core/fft.js';
import { buildScenario, runWorklet, runCore, energy, db } from './fixtures/aec-signals.mjs';

const SEEDS = [1, 2, 3];
const SEEDS10 = Array.from({ length: 10 }, (_, i) => i + 1);
const LAT = 2 * AEC_BLOCK; // задержка конвейера ворклета: два блока
const sec = (s, t) => Math.round(t * s.sr);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** Тот же фильтр 20 Гц, что у ядра на входах: остаток сравниваем с эхом после него (иначе НЧ эха «портит» ERLE). */
function hpf(x, sr) {
  const R = 1 - (2 * Math.PI * 20) / sr;
  const y = new Float64Array(x.length);
  let x1 = 0, y1 = 0;
  for (let i = 0; i < x.length; i++) { y1 = x[i] - x1 + R * y1; x1 = x[i]; y[i] = y1; }
  return y;
}
/** ERLE по настоящему остатку эха на [t0, t1): эхо / (выход − гитара − шум), всё после фильтра 20 Гц.
 *  Эха в окне почти нет (тише −50 dBFS) — null. */
function trueErle(s, out, t0, t1, lat = 0) {
  s._hp ??= { e: hpf(s.echo, s.sr), n: hpf(s.near, s.sr), z: hpf(s.noise, s.sr) };
  const i0 = sec(s, t0), i1 = Math.min(sec(s, t1), s.n - lat);
  let e = 0, r = 0;
  for (let i = i0; i < i1; i++) {
    const res = out[i + lat] - s._hp.n[i] - s._hp.z[i];
    e += s._hp.e[i] * s._hp.e[i];
    r += res * res;
  }
  return e < (i1 - i0) * 1e-5 ? null : db(e, r);
}
const erleWin = (s, out, t0, t1) => db(energy(s.mic, sec(s, t0), sec(s, t1)), energy(out, sec(s, t0), sec(s, t1)));
/** Худшее окно 0,5 с на [t0, t1): ERLE по настоящему остатку (окна без эха пропускаются). */
function worstWindow(s, out, t0, t1) {
  let worst = Infinity;
  for (let t = t0; t + 0.5 <= t1; t += 0.5) { const e = trueErle(s, out, t, t + 0.5); if (e !== null) worst = Math.min(worst, e); }
  return worst;
}

test('fft: совпадает с прямым ДПФ и обращается без потерь', () => {
  for (const n of [8, 64, 1024]) {
    const f = createRealFFT(n);
    const x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + 0.3 * Math.cos(i * 1.91) + (i % 7) / 10);
    const R = new Float64Array(n / 2 + 1), I = new Float64Array(n / 2 + 1);
    f.forward(x, R, I);
    for (const k of [0, 1, n / 4, n / 2]) {
      let sr = 0, si = 0;
      for (let m = 0; m < n; m++) { sr += x[m] * Math.cos((2 * Math.PI * m * k) / n); si -= x[m] * Math.sin((2 * Math.PI * m * k) / n); }
      assert.ok(Math.abs(sr - R[k]) < 1e-9 && Math.abs(si - I[k]) < 1e-9, `n=${n} k=${k}`);
    }
    const y = new Float64Array(n);
    f.inverse(R, I, y);
    for (let m = 0; m < n; m++) assert.ok(Math.abs(y[m] - x[m]) < 1e-12);
  }
});

test('delay: estimates 0/37/120/250 ms within ±2 ms', (t) => {
  for (const seed of SEEDS) {
    for (const d of [0, 37, 120, 250]) {
      const s = buildScenario('delay', seed, { delayMs: d });
      const est = estimateDelay(s.ref, s.mic, s.sr, 400);
      t.diagnostic(`seed ${seed} delay ${d} ms (tail ${s.room.tailMs} ms): est ${est.delayMs?.toFixed(2)} ms, conf ${est.confidence.toFixed(2)}`);
      assert.ok(Math.abs(est.delayMs - d) <= 2, `seed ${seed}, ${d} ms → ${est.delayMs}`);
    }
  }
  const s = buildScenario('delay', 4, { sr: 44100, delayMs: 120 });
  const est = estimateDelay(s.ref, s.mic, 44100, 400);
  assert.ok(Math.abs(est.delayMs - 120) <= 2);
});

test('delay: онлайн-оценка внутри AEC сходится к задержке ±2 мс', (t) => {
  for (const seed of SEEDS) {
    for (const d of [37, 250]) {
      const s = buildScenario('erle', seed, { delayMs: d });
      const a = createAec({ sampleRate: s.sr });
      a.process(s.mic, s.ref);
      t.diagnostic(`seed ${seed} ${d} ms: state.delayMs ${a.state.delayMs?.toFixed(2)}`);
      assert.ok(a.state.delayMs != null && Math.abs(a.state.delayMs - d) <= 2, `seed ${seed} ${d}: ${a.state.delayMs}`);
    }
  }
});

test('delay: стартовая задержка из прошлой проверки звука — опора выровнена сразу', () => {
  const s = buildScenario('erle', 2, { delayMs: 120 });
  const a = createAec({ sampleRate: s.sr, delayMs: 120 });
  assert.equal(a.state.delayMs, 120);
  assert.ok(Math.abs(a.state.offsetMs - 110) < 0.1, String(a.state.offsetMs)); // задержка − запас 10 мс
  const { out } = a.process(s.mic.subarray(0, sec(s, 2) - (sec(s, 2) % AEC_BLOCK)), s.ref.subarray(0, sec(s, 2) - (sec(s, 2) % AEC_BLOCK)));
  assert.ok(erleWin(s, out, 1, 2) > erleWin(s, createAec({ sampleRate: s.sr }).process(s.mic.subarray(0, out.length), s.ref.subarray(0, out.length)).out, 1, 2), 'с известной задержкой учится быстрее');
});

// Как в проверке звука: фраза Аккордия, на 0,8 с «вжух» (широкий спектр учит комнату сразу), дальше речь и оркестр.
test('aec: ERLE ≥ 20 dB on 2–5 s and 5–8 s after «вжух» (10 seeds, 48 kHz) and ≥ 16 dB at 44.1 kHz', (t) => {
  const r = [];
  for (const seed of SEEDS10) {
    const s = buildScenario('erle', seed, { whoosh: 0.8 });
    const a = createAec({ sampleRate: s.sr });
    const { out } = a.process(s.mic, s.ref);
    r.push([erleWin(s, out, 2, 5), erleWin(s, out, 5, 8)]);
  }
  t.diagnostic(`ERLE [2..5] mean ${mean(r.map((x) => x[0])).toFixed(1)} min ${Math.min(...r.map((x) => x[0])).toFixed(1)}; [5..8] mean ${mean(r.map((x) => x[1])).toFixed(1)} min ${Math.min(...r.map((x) => x[1])).toFixed(1)} dB`);
  for (const [i, [e25, e58]] of r.entries()) {
    assert.ok(e25 >= 20, `seed ${i + 1}: [2..5] ${e25.toFixed(1)} dB`);
    assert.ok(e58 >= 20, `seed ${i + 1}: [5..8] ${e58.toFixed(1)} dB`);
  }
  for (const seed of [1, 2, 3, 4]) {
    const s = buildScenario('erle', seed, { whoosh: 0.8, sr: 44100 });
    const { out } = createAec({ sampleRate: s.sr }).process(s.mic, s.ref);
    const e = erleWin(s, out, 2, 8);
    t.diagnostic(`44.1 kHz seed ${seed}: ERLE [2..8] ${e.toFixed(1)} dB`);
    assert.ok(e >= 16, `44.1 kHz seed ${seed}: ${e.toFixed(1)} dB`);
  }
});

// Без «вжуха» — только тональный материал: каждая новая нота — новые частоты; поэтому порог ниже. Регуляризация
// 0,3·средней (устойчивость на колокольчиках) замедляет обучение тихих бинов — см. отчёт, «Fix round 1».
test('aec: ERLE без «вжуха» (речь+оркестр, 10 seeds): в среднем ≥ 15 dB на 2–5 с и ≥ 19 dB на 5–8 с, каждый ≥ 10/15', (t) => {
  const r = [];
  for (const seed of SEEDS10) {
    const s = buildScenario('erle', seed);
    const { out } = createAec({ sampleRate: s.sr }).process(s.mic, s.ref);
    r.push([erleWin(s, out, 2, 5), erleWin(s, out, 5, 8)]);
  }
  t.diagnostic(`ERLE [2..5] ${r.map((x) => x[0].toFixed(1)).join(' ')}; [5..8] ${r.map((x) => x[1].toFixed(1)).join(' ')}`);
  assert.ok(mean(r.map((x) => x[0])) >= 15 && mean(r.map((x) => x[1])) >= 19);
  for (const [e25, e58] of r) { assert.ok(e25 >= 10); assert.ok(e58 >= 15); }
});

// Узкополосная опора: одни колокольчики, одни щелчки, мелодия колокольчиком. Фильтр не должен раскачиваться в бинах,
// которые опора почти не возбуждает (раньше ERLE уходила ниже нуля: остаток громче эха).
test('aec: narrowband reference (bells / clicks / bell melody) stays stable: no 0.5 s window with residual > echo + 3 dB', (t) => {
  const floor = { bells: 18, clickTrack: 7, bellMelody: 8 };
  for (const kind of ['bells', 'clickTrack', 'bellMelody']) {
    const means = [], worsts = [];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = buildScenario(kind, seed);
      const { out } = createAec({ sampleRate: s.sr }).process(s.mic, s.ref);
      means.push(trueErle(s, out, 6, 12)); worsts.push(worstWindow(s, out, 2, 12));
    }
    t.diagnostic(`${kind}: ERLE[6..12] ${means.map((x) => x.toFixed(1)).join(' ')} (mean ${mean(means).toFixed(1)}); worst 0.5 s ${worsts.map((x) => x.toFixed(1)).join(' ')}`);
    assert.ok(mean(means) >= floor[kind], `${kind}: mean ${mean(means).toFixed(1)}`);
    for (const w of worsts) assert.ok(w >= -3, `${kind}: остаток громче эха на ${(-w).toFixed(1)} дБ`);
  }
});

// Шаг слушает (setLearning(false)): веса, ERLE, задержка заморожены — даже если ребёнок играет громко и долго.
test('aec: learning off → filter, ERLE and delay frozen; on again → learns', () => {
  const s = buildScenario('erle', 3, { whoosh: 0.8 });
  const a = createAec({ sampleRate: s.sr });
  const B = a.blockSize, half = Math.floor(sec(s, 4) / B) * B;
  a.process(s.mic.subarray(0, half), s.ref.subarray(0, half));
  const before = a.exportState();
  assert.ok(before, 'к 4 с фильтр сошёлся');
  const erle = a.state.erleDb, delay = a.state.delayMs;
  a.setLearning(false);
  assert.equal(a.state.learning, false);
  // громкая «гитара» поверх эха на 4–6 с
  const mic = Float32Array.from(s.mic);
  for (let i = half; i < half + sec(s, 2); i++) mic[i] += 0.2 * Math.sin((2 * Math.PI * 330 * i) / s.sr);
  a.process(mic.subarray(half, half + Math.floor(sec(s, 2) / B) * B), s.ref.subarray(half, half + Math.floor(sec(s, 2) / B) * B));
  const after = a.exportState();
  assert.deepEqual(Array.from(after.W), Array.from(before.W), 'веса не изменились');
  assert.equal(a.state.erleDb, erle); assert.equal(a.state.delayMs, delay);
  a.setLearning(true);
  const k0 = half + Math.floor(sec(s, 2) / B) * B;
  a.process(s.mic.subarray(k0, k0 + 20 * B), s.ref.subarray(k0, k0 + 20 * B));
  assert.notDeepEqual(Array.from(a.exportState().W), Array.from(before.W), 'снова учится');
});

// «Двойной разговор» вне шагов (фильтр учится, ребёнок щиплет струну без спроса): адаптация на ноте замораживается,
// фильтр не разваливается. В шагах вопрос не стоит — пока шаг слушает, фильтр не учится вовсе (тест выше).
// Хвост ноты (тише порога «двойного разговора») фильтр немного «выучивает»: ERLE после ноты ниже, чем без неё
// (в среднем 18 против 30 дБ; до правок так же — см. отчёт).
test('aec: double-talk while learning — adaptation mostly frozen on the child, filter intact after (10 seeds)', (t) => {
  const rows = [], after = [];
  let frozen = 0, total = 0;
  for (const seed of SEEDS10) {
    const s = buildScenario('doubleTalk', seed, { whoosh: 0.3, listen: null });
    let f = 0, n = 0, div = 0;
    const w = runCore(s, { factory: createAec, latencyBlocks: 0, onBlock: (a, i) => { div = a.debug.diverged; if (i >= sec(s, 4.0) && i < sec(s, 4.4)) { n++; if (a.debug.frozen) f++; } } });
    const e = trueErle(s, w.res, 4.5, 5.0);
    frozen += f; total += n; after.push(e);
    rows.push(`${seed}: frozen ${f}/${n}, ERLE after ${e?.toFixed(1)}`);
    assert.equal(div, 0, `seed ${seed}: сработал сторож расходимости`);
    assert.ok(e >= 8, `seed ${seed}: ${e.toFixed(1)} dB`);
  }
  t.diagnostic(rows.join('; '));
  assert.ok(mean(after) >= 15, `mean ${mean(after).toFixed(1)}`);
  assert.ok(frozen >= 0.7 * total, `frozen ${frozen}/${total}`);
});

// Расходимость: основной фильтр «добавляет» звук (веса ×20) — через ~0,15 с он сброшен, гейт снова осторожен.
test('aec: divergence guard — residual louder than mic for 3 windows → filter dropped, careful gate', () => {
  const s = buildScenario('erle', 4, { whoosh: 0.8 });
  const a = createAec({ sampleRate: s.sr });
  const B = a.blockSize, n4 = Math.floor(sec(s, 4) / B) * B;
  a.process(s.mic.subarray(0, n4), s.ref.subarray(0, n4));
  const st = a.exportState();
  assert.ok(st);
  const bad = { ...st, W: st.W.map((x) => x * 20), erleDb: 20 };
  assert.ok(a.importState(bad));
  a.setLearning(false); // как в шаге: фоновый фильтр не учится, спасает только сторож
  const div0 = a.debug.diverged;
  let at = null, maxRatio = 0;
  for (let i = n4; i + B <= n4 + sec(s, 1); i += B) {
    const r = a.process(s.mic.subarray(i, i + B), s.ref.subarray(i, i + B));
    if (at === null && a.debug.diverged > div0) at = (i - n4) / s.sr;
    if (at !== null && i > n4 + sec(s, at + 0.05)) maxRatio = Math.max(maxRatio, energy(r.out) / (energy(s.mic, i, i + B) + 1e-12));
  }
  assert.ok(at !== null && at <= 0.2, `сторож сработал через ${at} с`);
  assert.ok(maxRatio <= 1.5, `после сброса остаток не громче микрофона: ×${maxRatio.toFixed(2)}`);
  assert.equal(a.state.converged, false);
});

// Между запусками: веса и задержка из прошлого раза; первую секунду звука фильтр «на испытании».
test('aec: exportState/importState — restored filter works at once; wrong room is discarded after 1 s', (t) => {
  const s = buildScenario('erle', 5, { whoosh: 0.8 });
  const a = createAec({ sampleRate: s.sr });
  assert.equal(a.exportState(), null, 'до схождения сохранять нечего');
  a.process(s.mic, s.ref);
  const st = a.exportState();
  assert.ok(st && st.W.length === 2 * a.partitions * (a.blockSize + 1) && st.U.length === a.blockSize + 1);
  // та же комната, новый запуск
  const b = createAec({ sampleRate: s.sr });
  assert.ok(b.importState(st));
  assert.equal(b.state.restored, 'probation');
  assert.equal(b.state.converged, false, 'на испытании гейт ещё осторожен');
  const { out } = b.process(s.mic, s.ref);
  const e01 = erleWin(s, out, 0.3, 1.0);
  t.diagnostic(`restored: ERLE[0.3..1.0 s] ${e01.toFixed(1)} dB, restored=${b.state.restored}`);
  assert.ok(e01 >= 15, `${e01.toFixed(1)} dB`);
  assert.equal(b.state.restored, 'kept');
  assert.equal(b.state.converged, true);
  // другая комната (другая задержка и отклик) — выбросить
  const s2 = buildScenario('erle', 9, { whoosh: 0.8, delayMs: 60 });
  const c = createAec({ sampleRate: s2.sr });
  assert.ok(c.importState(st));
  const n = Math.floor(sec(s2, 2.5) / c.blockSize) * c.blockSize;
  c.process(s2.mic.subarray(0, n), s2.ref.subarray(0, n));
  t.diagnostic(`other room: restored=${c.state.restored}`);
  assert.equal(c.state.restored, 'discarded');
  // не тот формат
  assert.equal(createAec({ sampleRate: 44100 }).importState(st), false);
  assert.equal(createAec({ sampleRate: s.sr, blockSize: 512 }).importState(st), false);
  assert.equal(b.importState({ ...st, W: st.W.map((x, i) => (i === 3 ? NaN : x)) }), false);
  assert.equal(b.importState(null), false);
});

// Перед скачком комната выучена; через 3 с задержка прыгает на 40 мс. «Сошёлся снова» — ERLE ≥ 15 дБ держится 1 с.
// Скачок замечает оценщик задержки (0,75–1,5 с — его подтверждения), дальше веса сдвигаются и фильтр доучивается.
test('aec: delay jump 120→160 ms re-converges (ERLE ≥ 15 dB) within 2.5 s; realign spread over several blocks', (t) => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const s = buildScenario('delayJump', seed, { whoosh: 0.8 });
    const a = createAec({ sampleRate: s.sr });
    const out = new Float32Array(s.n);
    const B = a.blockSize;
    let realignAt = null, realignBlocks = 0;
    for (let i = 0; i < s.n; i += B) {
      out.set(a.process(s.mic.subarray(i, i + B), s.ref.subarray(i, i + B)).out, i);
      if (i > 3 * s.sr && a.debug.realigning) realignBlocks++;
      if (realignAt === null && i > 3 * s.sr && Math.abs(a.state.delayMs - 160) <= 2) realignAt = i / s.sr - 3;
    }
    const win = [];
    for (let tt = 3; tt < 8; tt += 0.25) win.push([tt, trueErle(s, out, tt, tt + 0.25)]);
    let reconv = null;
    for (let j = 0; j + 4 <= win.length && reconv === null; j++) {
      if (win.slice(j, j + 4).every(([, e]) => e === null || e >= 15)) reconv = win[j][0] - 3;
    }
    const e = trueErle(s, out, 5.5, 6.0);
    t.diagnostic(`seed ${seed}: jump noticed after ${realignAt?.toFixed(2)} s, realign ${realignBlocks} blocks, ERLE[2.5..3.0 s after] ${e?.toFixed(1)} dB, re-converged after ${reconv?.toFixed(2)} s`);
    assert.ok(e === null || e >= 15, `seed ${seed}: ${e?.toFixed(1)} dB`);
    assert.ok(reconv !== null && reconv <= 2.5, `seed ${seed}: ${reconv}`);
    assert.ok(Math.abs(a.state.delayMs - 160) <= 2, `seed ${seed}: delay ${a.state.delayMs}`);
    assert.ok(realignBlocks >= 2, 'сдвиг опоры размазан по блокам');
  }
});

test('aec: speed — 10 s of 48 kHz (with the per-bin post-filter) in < 2 s in Node; worklet quantum p99 < 1.3 ms', async (t) => {
  const s = buildScenario('echoOnly', 1);
  createAec({ sampleRate: 48000, post: true }).process(s.mic.subarray(0, 512 * 20), s.ref.subarray(0, 512 * 20)); // прогрев JIT
  const a2 = createAec({ sampleRate: 48000, post: true });
  const t0 = performance.now();
  a2.process(s.mic, s.ref);
  const ms = performance.now() - t0;
  const w = await runWorklet(s.mic, s.ref, 48000, { timing: true });
  const sorted = [...w.times].sort((x, y) => x - y);
  const p99 = sorted[Math.floor(sorted.length * 0.99)];
  t.diagnostic(`core: ${s.n / 48000} s in ${ms.toFixed(0)} ms; worklet quantum: median ${sorted[sorted.length >> 1].toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, max ${sorted[sorted.length - 1].toFixed(3)} ms (budget 2.67 ms)`);
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);
  assert.ok(p99 < 1.3, `p99 ${p99.toFixed(3)} ms`);
});

test('worklet: тот же результат, что у ядра, с задержкой ровно 2 блока (с постфильтром и без)', async () => {
  const s = buildScenario('erle', 2, { delayMs: 37 });
  const n = 512 * 200;
  const mic = s.mic.subarray(0, n), ref = s.ref.subarray(0, n);
  for (const post of [true, false]) {
    const { out, echo } = createAec({ sampleRate: s.sr, post }).process(mic, ref);
    const w = await runWorklet(mic, ref, s.sr, { post });
    let d0 = 0, d1 = 0;
    for (let i = 0; i + LAT < n; i++) {
      d0 = Math.max(d0, Math.abs(w.res[i + LAT] - out[i]));
      d1 = Math.max(d1, Math.abs(w.echo[i + LAT] - echo[i]));
    }
    assert.ok(d0 < 1e-5 && d1 < 1e-5, `post=${post}: ${d0} ${d1}`);
    assert.ok(w.states.length > 0 && w.states[0].data.type === 'state');
  }
});

test('worklet: blockSize/tailMs/delayMs из processorOptions; learn/export/import/reconfigure', async () => {
  const s = buildScenario('erle', 6, { whoosh: 0.3, delayMs: 90 });
  const n = 128 * Math.floor(sec(s, 4) / 128);
  const learnOff = [{ sample: 128 * 10, data: { type: 'learn', on: false } }];
  const w = await runWorklet(s.mic.subarray(0, n), s.ref.subarray(0, n), s.sr, { blockSize: 512, delayMs: 90, messages: learnOff });
  assert.equal(w.proc.aec.blockSize, 512);
  assert.equal(w.proc.aec.state.learning, false);
  assert.equal(w.states.at(-1).data.state.learning, false);
  assert.equal(w.proc.aec.state.delayMs, 90, 'стартовая задержка; пока не учится — не трогаем');
  // учится → экспорт; новый ворклет → импорт
  const w2 = await runWorklet(s.mic.subarray(0, n), s.ref.subarray(0, n), s.sr, { messages: [{ sample: n - 128, data: { type: 'export' } }] });
  const snap = w2.states.find((x) => x.data.type === 'snapshot');
  assert.ok(snap && snap.data.state && snap.data.state.W.length > 0, 'снимок отдан');
  const w3 = await runWorklet(s.mic.subarray(0, 128 * 50), s.ref.subarray(0, 128 * 50), s.sr, { messages: [{ sample: 0, data: { type: 'import', state: snap.data.state } }] });
  assert.ok(w3.states.some((x) => x.data.type === 'imported' && x.data.ok === true));
  const p0 = w3.proc.aec.partitions;
  w3.proc.port.onmessage({ data: { type: 'reconfigure', maxDelayMs: 700 } });
  assert.ok(w3.proc.aec.partitions === p0 && w3.proc.opts.maxDelayMs === 700);
  assert.equal(w3.proc.aec.state.restored, 'probation', 'сошедшийся фильтр перенесён');
});

test('worklet: «наушники» (enable:false) — сырой микрофон на выходе 0, тишина на выходе 1', async () => {
  const s = buildScenario('erle', 3);
  const n = 512 * 40;
  const w = await runWorklet(s.mic.subarray(0, n), s.ref.subarray(0, n), s.sr, { messages: [{ sample: 0, data: { type: 'enable', on: false } }] });
  for (let i = 0; i < n; i += 997) { assert.equal(w.res[i], s.mic[i]); assert.equal(w.echo[i], 0); }
});

test('aec: process требует длину, кратную блоку; выходы той же длины', () => {
  const a = createAec({ sampleRate: 48000 });
  const r = a.process(new Float32Array(1024), new Float32Array(1024));
  assert.equal(r.out.length, 1024);
  assert.equal(r.echo.length, 1024);
  assert.throws(() => a.process(new Float32Array(100), new Float32Array(100)), RangeError);
});
