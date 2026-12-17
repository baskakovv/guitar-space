// Темп песни: удары в минуту и проценты, пределы, кнопки, ползунок, совет «помедленнее».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, textOf, findAll } from './fixtures/fake-dom.mjs';
import { songTempoRange, stepTempo, tempoPercent, tempoText } from '../app/js/core/song-tempo.js';
import { tempoAdvice } from '../app/js/steps/song-logic.js';

test('пределы 50–120 %, старт шага входит в пределы', () => {
  assert.deepEqual(songTempoRange(70), { min: 35, max: 84 });
  assert.deepEqual(songTempoRange(100, 40), { min: 40, max: 120 });
  assert.deepEqual(songTempoRange(50), { min: 30, max: 60 });
  assert.deepEqual(songTempoRange(60, 80), { min: 30, max: 80 });
});
test('шаг кнопок — до кратного 5 и не за предел', () => {
  const r = { min: 35, max: 84 };
  assert.deepEqual([stepTempo(56, 1, r), stepTempo(56, -1, r), stepTempo(60, 1, r), stepTempo(83, 1, r), stepTempo(35, -1, r)], [60, 55, 65, 84, 35]);
});
test('подпись: удары и проценты; без темпа песни — только удары', () => {
  assert.equal(tempoPercent(56, 70), 80);
  assert.equal(tempoText(56, 70), '♩ = 56 · 80 %');
  assert.equal(tempoText(56), '♩ = 56');
});
test('совет «помедленнее» не уходит ниже предела', () => {
  assert.equal(tempoAdvice({ accuracy: 0.3, tempo: 57, base: 70, min: 35 }).tempo, 50);
  assert.equal(tempoAdvice({ accuracy: 0.3, tempo: 52, base: 100, min: 51 }).tempo, 51);
  assert.deepEqual(tempoAdvice({ accuracy: 0.3, tempo: 50, base: 100, min: 50 }), { action: null, tempo: 50, line: null });
});

async function control(opts) {
  fakeDom();
  const { createSongTempo } = await import('../app/js/ui/song-tempo-ctl.js');
  const got = [];
  const ctl = createSongTempo({ tempo: 56, full: 70, onChange: (t) => got.push(t), ...opts });
  const range = findAll(ctl.el, (e) => e.tag === 'input')[0];
  const fire = (type, v) => { if (v != null) range.value = String(v); (range.listeners[type] ?? []).forEach((f) => f({ target: range })); };
  return { ctl, got, range, fire };
}
test('createSongTempo: крупно удары, мелко проценты; кнопки по 5; onChange один раз на нажатие', async () => {
  const { ctl, got } = await control();
  assert.match(textOf(ctl.el), /♩ = 56|♩= 56/); assert.match(textOf(ctl.el), /80 % от 70/);
  ctl.up.click(); ctl.down.click(); ctl.down.click();
  assert.deepEqual(got, [60, 55, 50]); assert.equal(ctl.get(), 50);
});
test('createSongTempo: пока ползунок тянут — меняются цифры, реплика (onChange) — когда отпустили', async () => {
  const { ctl, got, fire } = await control();
  fire('input', 44); fire('input', 41);
  assert.equal(ctl.get(), 41); assert.deepEqual(got, []); assert.match(textOf(ctl.el), /59 % от 70/);
  fire('change', 41); fire('change', 41);
  assert.deepEqual(got, [41]);
});
test('createSongTempo: setDisabled глушит кнопки и ползунок; на краю предела кнопка гаснет', async () => {
  const { ctl, got, range } = await control();
  ctl.setDisabled(true); ctl.up.click(); ctl.down.click();
  assert.deepEqual(got, []); assert.equal(range.disabled, true);
  ctl.setDisabled(false); ctl.set(84);
  assert.equal(ctl.up.disabled, true); assert.equal(ctl.down.disabled, false);
});
test('createSongTempo: setFull меняет основу и проценты', async () => {
  const { ctl } = await control();
  ctl.setFull(56); assert.match(textOf(ctl.el), /100 % от 56/);
});
