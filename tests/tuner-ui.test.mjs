// Экран тюнера «сам узнаёт струну» (docs/superpowers/specs/2026-12-19-tyuner-design.md): app/js/ui/tuner.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll, textOf } from './fixtures/fake-dom.mjs';
import { OPEN_STRINGS, midiToFreq } from '../app/js/core/notes.js';

const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const F = (s, cents = 0) => midiToFreq(OPEN_STRINGS[s - 1].midi) * 2 ** (cents / 1200);

async function mount(opts = {}) {
  const mk = fakeDom(); document.createElementNS = (ns, tag) => mk(tag);
  const subs = [], events = [], plucks = [], log = { mute: 0, tail: [], dings: 0, done: 0 };
  log.listening = [];
  const mic = { on: (type, fn) => { subs.push([type, fn]); return () => {}; }, tail: (on) => log.tail.push(on), listening: (on) => log.listening.push(on), mute: () => { log.mute++; }, unmute() {} };
  const app = { mic, audio: { ctx: { currentTime: 0 }, synth: { pluck: (m) => plucks.push(m), bell() {} } } };
  const { createTuner } = await import('../app/js/ui/tuner.js');
  const el = document.createElement('div');
  const tuner = createTuner(el, { strings: [6, 5, 4, 3, 2, 1], mic, app, onEvent: (e) => events.push(e.kind), ding: () => { log.dings++; }, onDone: () => { log.done++; }, ...opts });
  let t = 0;
  const play = (s, ms, cents = 0) => { for (let k = 0; k * 50 <= ms; k++) { t += 50; subs.filter(([ty]) => ty === 'note').forEach(([, f]) => f({ freq: F(s, typeof cents === 'function' ? cents(k * 50) : cents), tMs: t })); } };
  const gap = () => { t += 1000; };
  const chip = (s) => findAll(el, (e) => e.attrs?.['aria-label'] === `Струна ${s}`)[0];
  const cls = (c) => findAll(el, (e) => String(e.attrs?.class ?? e.className ?? '').split(' ').includes(c));
  return { el, tuner, events, plucks, log, play, gap, chip, cls, root: () => cls('tn')[0] };
}

test('Аккордий молчит на «низко / высоко / ✓»: события только «done»; стрелка и надпись живые', async () => {
  const t = await mount();
  try {
    t.play(6, 1000, -30); assert.match(textOf(t.el), /Подтяни/);
    t.gap(); t.play(6, 1200, 0);
    assert.deepEqual(t.events.filter((k) => k !== 'done'), [], t.events.join());
  } finally { t.tuner.destroy(); }
});

test('струна сама: после шестой дёрнули пятую — подпись «Пятая», без всякого «по очереди»', async () => {
  const t = await mount();
  try { t.play(6, 400, 0); assert.match(textOf(t.el), /Шестая/); t.gap(); t.play(5, 400, 20); assert.match(textOf(t.el), /Пятая/); assert.match(textOf(t.el), /Ослабь/); }
  finally { t.tuner.destroy(); }
});

test('✓: значок получает галочку, звучит «дзынь», микрофон при этом не глохнет', async () => {
  const t = await mount();
  try { t.play(6, 1200, 0); assert.ok(t.chip(6).classList.has('done')); assert.equal(t.log.dings, 1); assert.equal(t.log.mute, 0); }
  finally { t.tuner.destroy(); }
});

test('проверка струн: нужна только шестая — onDone один раз, когда у неё ✓; остальные значки тоже есть', async () => {
  const t = await mount({ strings: [6] });
  try {
    assert.ok(t.chip(1) && t.chip(6)); assert.ok(t.chip(6).classList.has('want') && !t.chip(1).classList.has('want'));
    t.play(1, 1200, 0); assert.equal(t.log.done, 0);
    t.gap(); t.play(6, 1200, 0); t.gap(); t.play(6, 1200, 0); assert.equal(t.log.done, 1);
  } finally { t.tuner.destroy(); }
});

test('нажатие на значок — образец ноты этой струны, микрофон на это время молчит', async () => {
  const t = await mount();
  try { t.chip(2).listeners.click.forEach((f) => f({})); assert.deepEqual(t.plucks, [OPEN_STRINGS[1].midi]); assert.equal(t.log.mute, 1); }
  finally { t.tuner.destroy(); }
});

test('затихло: стрелка тусклая на итоге (не в нуле), «Было +25 — дёрни ещё», коридор и график остаются', async () => {
  const t = await mount();
  try {
    t.play(4, 1000, 25); await tick(650);
    assert.equal(t.root().dataset.quiet, '1'); assert.match(textOf(t.el), /Было \+25/);
    assert.ok(t.cls('tn-band')[0]?.attrs.d, 'коридор'); assert.ok(t.cls('tn-graph-line')[0]?.attrs.d, 'график');
    assert.notEqual(t.cls('tn-needle')[0].style.transform, 'rotate(0deg)');
  } finally { t.tuner.destroy(); }
});

test('пока тюнер открыт, микрофон ведёт высоту до тишины (mic.tail), закрыли — обычный режим', async () => {
  const t = await mount(); t.tuner.destroy(); assert.deepEqual(t.log.tail, [true, false]);
});

test('тюнер слушает, как шаги урока: listening(true) — не сошёлся фильтр эха (звуковая карта, наушники) — сырой микрофон; закрыли — false', async () => {
  const t = await mount();
  assert.deepEqual(t.log.listening, [true]);
  t.tuner.destroy(); t.tuner.destroy();
  assert.deepEqual(t.log.listening, [true, false], 'общий счётчик с шагами урока: снимается один раз');
});
