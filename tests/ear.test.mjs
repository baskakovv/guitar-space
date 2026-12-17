// «Ухо» (app/js/core/ear.js): что оно должно слышать и чего не должно. Полный путь микрофона — tests/mic.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEar, centsOf } from '../app/js/core/ear.js';

const SR = 48000, WIN = 32768;
const hz = (m) => 440 * 2 ** ((m - 69) / 12), midi = (f) => f && Math.round(69 + 12 * Math.log2(f / 440));
const hiss = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; };
const room = (a = 0.0003) => (i) => a * hiss(i);
/** Щипок струны в секунду at; bend(t) — во сколько раз уплыла высота (голос). */
function pluck(at, m, { a = 0.2, bend = null, parts = 8 } = {}) {
  let ph = 0;
  return (i) => {
    const t = i / SR - at; if (t < 0) return 0;
    ph += (2 * Math.PI * hz(m) * (bend ? bend(t) : 1)) / SR;
    let v = 0; for (let h = 1; h <= parts; h++) v += (Math.sin(h * ph + h) / h) * Math.exp(-t * (1.2 + 0.3 * h)); // 60 дБ за ~4,5 с, как у нейлона
    return a * v * Math.min(1, t / 0.003);
  };
}
const knock = (at, a = 0.5) => (i) => { const t = i / SR - at; return t < 0 ? 0 : a * Math.exp(-t / 0.012) * hiss(i + 3); };
/** Прогон: сигналы (и эхо) складываются, ухо получает снимок раз в stepMs. → [{t, midi, freq}] */
function listen(parts, { sec = 1.6, echo = [], stepMs = 30, opts = {} } = {}) {
  const n = Math.round(sec * SR), x = new Float32Array(n), e = new Float32Array(n);
  for (let i = 0; i < n; i++) { for (const p of parts) x[i] += p(i); for (const p of echo) { const v = p(i); x[i] += v; e[i] += v; } }
  const ear = createEar({ sampleRate: SR }), out = [], step = Math.round((stepMs * SR) / 1000);
  for (let now = step; now <= n; now += step) {
    const cut = (y) => { const b = new Float32Array(WIN), from = now - WIN; b.set(y.subarray(Math.max(0, from), now), Math.max(0, -from)); return b; };
    for (const o of ear.feed(cut(x), echo.length ? cut(e) : null, now, opts)) out.push({ t: o.at / SR, midi: midi(o.freq), freq: o.freq });
  }
  return out;
}
const notes = (r) => r.map((o) => o.midi), pitched = (r) => notes(r).filter(Boolean);

test('каждая нота первых пяти ладов всех шести струн: одна, верная, в своё время', () => {
  for (const open of [40, 45, 50, 55, 59, 64]) for (const fret of [0, 1, 2, 3, 5]) {
    const r = listen([room(), pluck(0.5, open + fret)], { sec: 1 });
    assert.deepEqual(notes(r), [open + fret], `midi ${open + fret}`);
    assert.ok(Math.abs(r[0].t - 0.5) < 0.025, `время ${r[0].t}`); assert.ok(Math.abs(centsOf(r[0].freq, hz(open + fret))) < 15);
  }
});
test('мелодия без глушения: прошлые струны звенят, каждая новая слышна', () => {
  const tune = [60, 62, 64, 65, 67, 64, 60];
  assert.deepEqual(notes(listen([room(), ...tune.map((m, i) => pluck(0.4 + 0.3 * i, m))], { sec: 3 })), tune);
});
test('подсказка не выдаёт желаемое за действительное: соседний лад, другая струна, октава — услышано то, что сыграно', () => {
  for (const [played, want] of [[60, 61], [64, 65], [57, 55], [55, 59], [52, 64], [64, 52], [45, 57]]) {
    const r = pitched(listen([room(), pluck(0.5, played)], { sec: 1, opts: { hint: [want] } }));
    assert.deepEqual(r, [played], `сыграно ${played}, ждали ${want}`);
  }
});
test('задели соседнюю струну: услышана та, которую ждёт шаг', () => {
  const both = () => [room(), pluck(0.5, 64, { a: 0.15 }), pluck(0.51, 59, { a: 0.2 })];
  assert.deepEqual(notes(listen(both(), { opts: { hint: [64] } })), [64]); assert.deepEqual(notes(listen(both(), { opts: { hint: [59] } })), [59]);
});
test('стук — щипок без высоты; тишина, шум комнаты, цифровой ноль — ничего', () => {
  assert.deepEqual(notes(listen([room(), knock(0.5)])), [null]);
  assert.deepEqual(listen([room()]), []); assert.deepEqual(listen([() => 0]), []); assert.deepEqual(listen([room(0.02)], { sec: 3 }), []);
});
test('голос рядом: высота плывёт — не нота', () => {
  assert.deepEqual(pitched(listen([room(), pluck(0.5, 57, { bend: (t) => 2 ** (Math.min(t, 0.4) * 1.5) })])), []);
});
test('игра звучит рядом: её ноту не засчитываем, ребёнка на других частотах слышим', () => {
  const app = () => [60]; // в этот миг играет до первой октавы
  assert.deepEqual(pitched(listen([room()], { echo: [pluck(0.5, 60, { a: 0.4 })], opts: { app: () => app().map(hz) } })), []);
  assert.deepEqual(pitched(listen([room(), pluck(0.5, 60, { a: 0.1 })], { opts: { app: () => app().map(hz) } })), [], 'пробилась мимо оценки эха');
  assert.deepEqual(pitched(listen([room(), pluck(0.52, 64, { a: 0.2 })], { echo: [pluck(0.5, 60, { a: 0.2 })], opts: { app: () => app().map(hz), hint: [64] } })), [64]);
});
test('оценки эха нет (blind): ноту, которую играет сама игра, не засчитываем, даже если её ждут; остальные слышим', () => {
  const r = (m) => pitched(listen([room(), pluck(0.5, m)], { opts: { blind: true, hint: [m], app: () => [hz(60)] } }));
  assert.deepEqual(r(60), []); assert.deepEqual(r(64), [64]);
});
test('занятый экран: снимок раз в 400 мс — те же ноты в то же время', () => {
  const tune = [60, 64, 67, 62], make = () => [room(), ...tune.map((m, i) => pluck(0.65 + 0.35 * i, m))];
  const a = listen(make(), { sec: 2.8 }), b = listen(make(), { sec: 2.8, stepMs: 400 });
  assert.deepEqual(notes(b), tune); a.forEach((o, i) => assert.ok(Math.abs(o.t - b[i].t) < 0.025, `${o.t} и ${b[i].t}`));
});
test('reset: после смены источника прежний звук — не щипок', () => {
  const ear = createEar({ sampleRate: SR }), s = pluck(0, 60), hum = Float32Array.from({ length: SR }, (_, i) => s(i));
  const at = (now) => { const b = new Float32Array(WIN), from = now - WIN; b.set(hum.subarray(Math.max(0, from), now), Math.max(0, -from)); return b; };
  for (let now = 1440; now < 24000; now += 1440) ear.feed(new Float32Array(WIN), null, now);
  ear.reset();
  const out = []; for (let now = 24000; now < SR; now += 1440) out.push(...ear.feed(at(now), null, now));
  assert.deepEqual(out, []);
});
