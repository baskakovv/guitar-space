// Знак «что делать»: хлопать, стучать, петь или играть (app/js/ui/action-cue.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
const textOfEl = (e) => [e.textContent ?? '', ...(e.children ?? []).map((c) => (typeof c === 'string' ? c : textOfEl(c)))].join(' ');
import { readFileSync, readdirSync } from 'node:fs';
import { fakeDom, findAll, textOf } from './fixtures/fake-dom.mjs';
fakeDom();
const { cueOf, CUES, createCue, BIG_MS } = await import('../app/js/ui/action-cue.js');
const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const cls = (root, c) => findAll(root, (e) => String(e.className).split(' ').includes(c));

test('у каждого шага свой знак', () => {
  for (const type of ['play', 'song', 'melt', 'meteors', 'chord', 'checkStrings', 'record', 'tune']) assert.equal(cueOf({ type }), 'guitar', type);
  for (const input of ['string', 'clap']) assert.equal(cueOf({ type: 'echo', input }), 'listen', 'первым играет Аккордий');
  assert.equal(cueOf({ type: 'pulse', action: 'clap' }), 'clap'); assert.equal(cueOf({ type: 'pulse', action: 'tap' }), 'tap'); assert.equal(cueOf({ type: 'pulse', action: 'step' }), null);
  assert.equal(cueOf({ type: 'sing' }), 'sing'); for (const type of ['say', 'quiz', 'finish', 'video', 'ear', 'checklist', 'mistake', 'soon']) assert.equal(cueOf({ type }), null, type);
  assert.equal(cueOf({ type: 'song', perform: true }), 'listen', 'сначала «Смотри»'); assert.equal(cueOf({ type: 'song', perform: true, concert: true }), 'guitar'); assert.equal(cueOf({ type: 'song', listenOnly: true }), 'listen');
  assert.equal(cueOf({ type: 'rhythm', ways: ['listen', 'clap'] }), null); // поезд сам говорит, когда что
});
test('ни один шаг готовых уроков не остался без решения', () => {
  for (const f of readdirSync('app/content/lessons')) for (const s of JSON.parse(readFileSync(`app/content/lessons/${f}`, 'utf8')).steps) { const c = cueOf(s); assert.ok(c === null || CUES[c], `${f} ${s.type}`); }
});
test('для каждого знака есть слово и реплика', () => { for (const k of ['listen', 'clap', 'tap', 'sing', 'guitar']) { assert.equal(CUES[k].length, 2); assert.ok(common.cueLines[k].id); } });
function make() { const timers = [], said = [], host = document.createElement('div'), slot = document.createElement('div'); const cue = createCue({ host, slot, lines: common.cueLines, say: (l) => said.push(l.id), later: (ms, fn) => timers.push([ms, fn]) }); return { cue, host, slot, timers, said }; }
test('сначала крупно, через две секунды — маленький в углу; нажатие повторяет голосом', () => {
  const t = make(); t.cue.show('guitar'); assert.match(textOf(t.host), /Играем на гитаре/); assert.equal(cls(t.host, 'cue-big').length, 1);
  assert.equal(t.timers[0][0], BIG_MS); assert.ok(BIG_MS >= 1800 && BIG_MS <= 2500); t.timers[0][1](); assert.equal(cls(t.host, 'cue-big').length, 0);
  const small = cls(t.slot, 'cue-small')[0]; assert.equal(small.hidden, false);
  assert.match(textOfEl(small), /🎸.*Играем/, 'маленькая табличка: значок и слово — понятно без крупного знака'); small.click(); assert.deepEqual(t.said, ['C-cue-guitar']); assert.equal(cls(t.host, 'cue-big').length, 1);
});
test('смена способа меняет знак, шаг без знака и конец шага его снимают', () => {
  const t = make(); t.cue.show('clap'); t.cue.show('sing'); assert.equal(cls(t.host, 'cue-big').length, 1); assert.match(textOf(t.host), /Поём/);
  t.timers[0][1](); assert.equal(cls(t.host, 'cue-big').length, 1, 'таймер прошлого знака новый не гасит');
  t.cue.show(null); assert.equal(cls(t.host, 'cue-big').length, 0); assert.equal(cls(t.slot, 'cue-small')[0].hidden, true); t.cue.show('sing', { big: false }); assert.equal(cls(t.host, 'cue-big').length, 0); assert.equal(cls(t.slot, 'cue-small')[0].hidden, false);
});
test('тот же знак второй раз крупно не всплывает', () => {
  const t = make(); t.cue.show('guitar'); t.timers[0][1](); t.cue.show('guitar'); assert.equal(cls(t.host, 'cue-big').length, 0); t.cue.show('listen'); assert.match(textOf(t.host), /Слушаем/);
});
