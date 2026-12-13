import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fretX, noteCenterX, stringY, sequenceToEvents, rhythmSyllable, restString, clampTagX, fingerFor, fingersUsed, ANIMALS } from '../app/js/ui/visuals/geometry.js';
import { validateLesson } from '../app/js/core/lesson.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('fretX: порожек в нуле, последний лад на ширине', () => {
  near(fretX(0, 5, 800), 0);
  near(fretX(5, 5, 800), 800);
  near(fretX(12, 12, 640), 640);
});
test('fretX: монотонно растёт, расстояния между ладами убывают', () => {
  let prevGap = Infinity;
  for (let n = 1; n <= 12; n++) {
    const gap = fretX(n, 12, 1000) - fretX(n - 1, 12, 1000);
    assert.ok(gap > 0 && gap < prevGap, `лад ${n}`);
    prevGap = gap;
  }
});
test('fretX: правило 12-TET (отношение расстояний 2^(-1/12))', () => {
  const g1 = fretX(1, 12, 1000) - fretX(0, 12, 1000);
  const g2 = fretX(2, 12, 1000) - fretX(1, 12, 1000);
  near(g2 / g1, Math.pow(2, -1 / 12), 1e-9);
});
test('noteCenterX: середина клетки лада, открытая — левее порожка', () => {
  const c = noteCenterX(2, 5, 800);
  assert.ok(c > fretX(1, 5, 800) && c < fretX(2, 5, 800));
  assert.ok(noteCenterX(0, 5, 800) < 0);
});
test('stringY: 1-я сверху, 6-я снизу, равномерно', () => {
  assert.ok(stringY(1, 300, 30) < stringY(6, 300, 30));
  near(stringY(1, 300, 30), 30);
  near(stringY(6, 300, 30), 270);
  near(stringY(3, 300, 30) - stringY(2, 300, 30), stringY(4, 300, 30) - stringY(3, 300, 30));
});
test('sequenceToEvents: [6,5,4,3] ×2 → 8 событий по кругу', () => {
  const ev = sequenceToEvents([6, 5, 4, 3], 2);
  assert.equal(ev.length, 8);
  assert.deepEqual(ev.map(e => e.beat), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(ev.map(e => e.strings[0]), [6, 5, 4, 3, 6, 5, 4, 3]);
  assert.deepEqual(ev[1].sf, ['5-0']);
  assert.equal(ev[0].durBeats, 1);
});
test('sequenceToEvents: R1 [6] ×8 и beatsPerNote', () => {
  const ev = sequenceToEvents([6], 8);
  assert.equal(ev.length, 8);
  const e2 = sequenceToEvents([1, 2], 1, 2);
  assert.deepEqual(e2.map(e => e.beat), [0, 2]);
  assert.equal(e2[0].durBeats, 2);
});
test('слоги ритма по длительности', () => {
  assert.equal(rhythmSyllable(0.5), 'ти');
  assert.equal(rhythmSyllable(1), 'та');
  assert.equal(rhythmSyllable(1.5), 'та·ти');
  assert.equal(rhythmSyllable(2), 'та-а');
  assert.equal(rhythmSyllable(3), 'та-а-а');
  assert.equal(rhythmSyllable(4), 'та-а-а-а');
});

const lesson = show => ({
  id: 'T9', planet: 'p', title: 't', kind: 'new',
  steps: [{ type: 'say', block: 'new', id: 'T9-01', text: 'привет', show }, { type: 'finish', block: 'final', id: 'T9-02', text: 'пока' }],
});
test('validateLesson: новые show kinds', () => {
  assert.deepEqual(validateLesson(lesson({ kind: 'fretboard', labels: 'animals', marks: [{ sf: '2-1', finger: 1 }, { sf: '3-2', finger: 2 }], target: { string: 6, finger: 'p' } })), []);
  assert.deepEqual(validateLesson(lesson({ kind: 'fretboard' })), []);
  assert.deepEqual(validateLesson(lesson({ kind: 'tab', song: 'pozyvnye', level: 'green', bars: [0, 1], labels: 'fingers' })), []);
  assert.deepEqual(validateLesson(lesson({ kind: 'exercise', targets: [6, 5, 4, 3], finger: 'p' })), []);
});
test('validateLesson: плохие show отклоняются', () => {
  assert.match(validateLesson(lesson({ kind: 'fretboard', marks: [{ sf: '9-9' }] })).join('\n'), /fretboard/);
  assert.match(validateLesson(lesson({ kind: 'fretboard', labels: 'xx' })).join('\n'), /labels/);
  assert.match(validateLesson(lesson({ kind: 'fretboard', target: { string: 7 } })).join('\n'), /target/);
  assert.match(validateLesson(lesson({ kind: 'tab', song: 'x', level: 'blue' })).join('\n'), /level/);
  assert.match(validateLesson(lesson({ kind: 'exercise', targets: [], finger: 'p' })).join('\n'), /targets/);
  assert.match(validateLesson(lesson({ kind: 'exercise', targets: [6], finger: 'z' })).join('\n'), /finger/);
});

test('restString: p опирается на более тонкую струну, i/m/a — без опоры', () => {
  assert.equal(restString('p', 6), 5);
  assert.equal(restString('p', 3), 2);
  assert.equal(restString('p', 1), null);
  assert.equal(restString('i', 3), null);
  assert.equal(restString('a', 1), null);
});
test('звери-струны: таблица совпадает с common.json', async () => {
  const { readFileSync } = await import('node:fs');
  const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
  const words = { 1: 'комарик', 2: 'птичка', 3: 'зайка', 4: 'лисичка', 5: 'волк', 6: 'медведь' };
  for (let n = 1; n <= 6; n++) {
    assert.equal(ANIMALS[n].name, words[n]);
    assert.match(common.stringNames[n - 1].text, new RegExp(words[n]));
  }
  assert.equal(ANIMALS[6].emoji, '🐻');
});
test('события sequenceToEvents: цвет и подпись по струне (через sfToMidi)', async () => {
  const { sfToMidi, midiToName } = await import('../app/js/core/notes.js');
  const ev = sequenceToEvents([6, 1], 1);
  const cols = ev.map(e => midiToName(sfToMidi(e.sf[0])).color);
  assert.deepEqual(cols, ['#ffd60a', '#ffd60a']);
  assert.equal(midiToName(sfToMidi(sequenceToEvents([3], 1)[0].sf[0])).solfege, 'соль');
});
test('validateLesson: дополнительные плохие show', () => {
  const e = x => validateLesson(lesson(x)).join('\n');
  assert.match(e({ kind: 'tab', song: 's', level: 'green', bars: [3, 1] }), /bars/);
  assert.match(e({ kind: 'tab', song: 's', level: 'green', labels: 'zz' }), /labels/);
  assert.match(e({ kind: 'fretboard', target: { string: 3, finger: 'x' } }), /target\.finger/);
  assert.match(e({ kind: 'fretboard', marks: [{ sf: '2-1', finger: 5 }] }), /finger/);
  assert.deepEqual(validateLesson(lesson({ kind: 'exercise', targets: [3, 2], finger: 'im' })), []);
  assert.deepEqual(validateLesson(lesson({ kind: 'exercise', targets: [1, 2, 3], finger: 'ima' })), []);
});

test('demoSequence: целые круги, минимум 4 ноты', async () => {
  const { demoSequence } = await import('../app/js/ui/visuals/geometry.js');
  assert.equal(demoSequence([6], undefined).length, 4);
  assert.equal(demoSequence([6, 5, 4, 3], undefined).length, 4);
  assert.equal(demoSequence([1, 2, 3], undefined).length, 6);
  assert.deepEqual(demoSequence([1, 2, 3], undefined).map(x => x[0]), [1, 2, 3, 1, 2, 3]);
  assert.equal(demoSequence([6, 5], 3).length, 6);
});

test('fitScale: помещается → 1, высокий, широкий, нулевой хост', async () => {
  const { fitScale } = await import('../app/js/ui/visuals/geometry.js');
  assert.equal(fitScale(900, 400, 1000, 500), 1);
  assert.equal(fitScale(900, 600, 1000, 450), 0.75);
  assert.equal(fitScale(1200, 400, 900, 500), 0.75);
  assert.equal(fitScale(1200, 800, 600, 400), 0.5);
  assert.equal(fitScale(900, 600, 0, 0), 1);
  assert.equal(fitScale(900, 600, 1000, 0), 1);
});

test('fingerFor: строковые коды как раньше (по струне R3), одна буква — для всех', () => {
  assert.deepEqual(fingerFor('p', [6, 5, 4]), ['p', 'p', 'p']);
  assert.deepEqual(fingerFor('ima', [1, 2, 3]), ['a', 'm', 'i']);
  assert.deepEqual(fingerFor('im', [3, 2, 1]), ['i', 'm', 'i']);   // нет своего у 1-й: первый из кода
});
test('fingerFor: карта по струнам, im чередует i/m внутри круга (count = 1)', () => {
  const spec = { 3: 'p', 1: 'im' };
  assert.deepEqual(fingerFor(spec, [3, 1, 3, 1]), ['p', 'i', 'p', 'm']);
  assert.deepEqual(fingerFor(spec, [3, 1, 3, 1]), ['p', 'i', 'p', 'm']);   // повторный вызов даёт то же
  assert.deepEqual(fingerFor(spec, ['3-0', '1-0', '3-0', '1-0']), ['p', 'i', 'p', 'm']);
  assert.deepEqual(fingerFor({ 2: 'im', 3: 'a' }, [2, 2, 2, 3]), ['i', 'm', 'i', 'a']);
});
test('fingerFor: im чередует через круги (count)', () => {
  assert.deepEqual(fingerFor({ 1: 'im' }, [1], 4), ['i', 'm', 'i', 'm']);
  assert.deepEqual(fingerFor({ 3: 'p', 1: 'im' }, [3, 1], 2), ['p', 'i', 'p', 'm']);
  assert.deepEqual(fingerFor({ 1: 'im', 3: 'p' }, [1, 1, 3], 2), ['i', 'm', 'p', 'i', 'm', 'p']);
  assert.deepEqual(fingerFor({ 1: 'im' }, [1], 8).join(''), 'imimimim');
  assert.deepEqual(fingerFor('ima', [1, 2], 2), ['a', 'm', 'a', 'm']);
});
test('fingersUsed: различные пальцы в порядке появления', () => {
  assert.deepEqual(fingersUsed({ 3: 'p', 1: 'im' }, [3, 1, 3, 1]), ['p', 'i', 'm']);
  assert.deepEqual(fingersUsed('p', [6]), ['p']);
  assert.deepEqual(fingersUsed('ima', [1, 2, 3]), ['a', 'm', 'i']);
});
test('validateLesson: finger-карта по струнам', () => {
  const ex = finger => lesson({ kind: 'exercise', targets: [3, 1, 3, 1], finger });
  assert.deepEqual(validateLesson(ex({ 3: 'p', 1: 'im' })), []);
  assert.match(validateLesson(ex({ 3: 'p', 7: 'i' })).join('\n'), /finger/);
  assert.match(validateLesson(ex({ 3: 'p', 1: 'z' })).join('\n'), /finger/);
  assert.match(validateLesson(ex({ 3: 'p' })).join('\n'), /струн/);
  assert.match(validateLesson(ex({ 3: 'ima', 1: 'p' })).join('\n'), /finger/);
});

import { handLayout } from '../app/js/ui/visuals/hand.js';
test('рука: большой палец рядом с указательным, между ними нет других пальцев', () => {
  for (const hand of ['left', 'right']) {
    const { fingers, thumbY } = handLayout(hand);
    const all = [...Object.entries(fingers).map(([k, y]) => [k, y]), ['thumb', thumbY]].sort((a, b) => a[1] - b[1]).map(x => x[0]);
    const idx = all.indexOf(String(hand === 'left' ? 1 : 'i'));
    assert.ok(Math.abs(all.indexOf('thumb') - idx) === 1, `${hand}: ${all}`);
    // большой с края: у левой сверху, у правой снизу
    assert.equal(all.indexOf('thumb'), hand === 'left' ? 0 : all.length - 1);
  }
  assert.deepEqual(Object.keys(handLayout('left').fingers), ['1', '2', '3', '4']);
  assert.deepEqual(Object.keys(handLayout('right').fingers), ['k', 'a', 'm', 'i']);
});

test('clampTagX: метка рано/вовремя/поздно не вылезает за дорожку', () => {
  assert.equal(clampTagX(500, 100, 64, 640), 500);
  assert.equal(clampTagX(70, 100, 64, 640), 114);       // CLIP_X + w/2
  assert.equal(clampTagX(630, 100, 64, 640), 590);      // VB_W − w/2
});

import { bubbleLines, bubbleMode } from '../app/js/ui/bubble-pos.js';
test('реплика: центр, пока влезает в три строки; иначе широкая полоса, но не во время прогона', () => {
  assert.equal(bubbleLines(32, 32), 1);
  assert.equal(bubbleLines(193, 32.2), 6);
  assert.equal(bubbleLines(97, 32.2), 3);
  assert.equal(bubbleMode({ lines: 3 }), 'center');
  assert.equal(bubbleMode({ lines: 6 }), 'wide');
  assert.equal(bubbleMode({ lines: 6, running: true }), 'center');
  assert.equal(bubbleMode({ lines: 4, maxLines: 4 }), 'center');
});

import { eventFingers, noteChips, defaultFingerMap } from '../app/js/ui/visuals/geometry.js';
import { createLane } from '../app/js/ui/visuals/lane.js';
test("метки нот 'fingers': 1-0 чередует i, m; 3-0 — p; 2-1 — лад «1», правый m и левый квадрат 1", () => {
  const ev = (sf, beat) => ({ sf: [sf], beat, durBeats: 1 });
  const evs = [ev('1-0', 0), ev('3-0', 1), ev('1-0', 2), ev('1-0', 3)];
  const keys = eventFingers(evs);
  assert.deepEqual(keys, ['i', 'p', 'm', 'i']);
  assert.deepEqual(noteChips(evs[0], 0, keys[0]), { text: '0', right: 'i', left: null });
  assert.deepEqual(noteChips(evs[1], 0, keys[1]), { text: '0', right: 'p', left: null });
  const fr = { sf: ['2-1'], beat: 0, durBeats: 1 };
  assert.deepEqual(noteChips(fr, 0, 'm'), { text: '1', right: 'm', left: 1 });
  assert.deepEqual(noteChips({ sf: ['2-3'] }, 0, 'm'), { text: '3', right: 'm', left: 3 });
  assert.deepEqual(defaultFingerMap([fr]), { 2: 'm' });
});
test("дорожка: режим по умолчанию 'fingers', всегда 6 рельсов, 'vn' нигде нет", async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const src = readFileSync(new URL('../app/js/ui/visuals/lane.js', import.meta.url), 'utf8');
  assert.match(src, /labels = 'fingers'/);
  for (const f of ['../app/js/ui/visuals/lane.js', '../app/js/steps/song-logic.js', '../app/js/core/lesson.js']) {
    assert.ok(!/'vn'/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f);
  }
  assert.equal(typeof createLane, 'function');
});
test('show.tab: finger проверяется', () => {
  const t = finger => validateLesson(lesson({ kind: 'tab', song: 'pozyvnye', level: 'green', finger }));
  assert.deepEqual(t({ 3: 'p', 1: 'im' }), []);
  assert.ok(t({ 3: 'x' }).length > 0);
  assert.ok(t('zz').length > 0);
});
test('палец аккорда стоит над верхней нотой', () => {
  const ch = { sf: ['3-0', '1-0'] };
  assert.equal(noteChips(ch, 1, 'i').right, 'i');
  assert.equal(noteChips(ch, 0, 'i').right, null);
});

test('дорожка aspect: viewBox шире по заданному отношению, высота прежняя; без aspect — 1000', async () => {
  const { fakeDom, findAll } = await import('./fixtures/fake-dom.mjs');
  const mk = fakeDom();
  globalThis.document.createElementNS = (_ns, tag) => mk(tag);
  globalThis.requestAnimationFrame ??= () => 0;
  const ev = { sf: ['2-1'], beat: 0, durBeats: 1 };
  const box = (opts) => { const host = mk('div'); createLane(host, { events: [ev], beatsPerBar: 4, ...opts }); const svg = findAll(host, (e) => e.tag === 'svg')[0]; return svg.attrs.viewBox.split(' ').map(Number).slice(2); };
  const [wA, hA] = box({});
  const [wB, hB] = box({ aspect: 4 });
  assert.equal(wA, 1000);
  assert.equal(hB, hA);
  assert.equal(wB, Math.round(hA * 4));
  assert.equal(box({ aspect: 1 })[0], 1000);
});
