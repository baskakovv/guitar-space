// Топливо: знакомые игры перед новым уроком (app/js/core/fuel.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fuelNeed, needsFuel, creditSec, buildFuelRun, stepSkills, FUEL_STEP_MAX } from '../app/js/core/fuel.js';
import { emptyState, parse, serialize, addFuel, completeLesson, setCurrent, practice } from '../app/js/store/progress.js';
import { validateTrainings } from '../app/js/core/lesson.js';

const D = '2026-12-17';
const lesson = (id) => JSON.parse(readFileSync(new URL(`../app/content/lessons/${id}.json`, import.meta.url), 'utf8'));
const common = JSON.parse(readFileSync(new URL('../app/content/common.json', import.meta.url), 'utf8'));
const stateWith = ({ old = 0, today = 0 }) => {
  const s = emptyState();
  for (let i = 0; i < old; i++) s.done[`O${i}`] = { stars: 2, first: '2026-12-12', last: D, times: 2 };
  for (let i = 0; i < today; i++) s.done[`N${i}`] = { stars: 2, first: D, last: D, times: 1 };
  return s;
};

test('первый новый урок дня 150 с, второй 300, дальше 480; новичку топливо не нужно', () => {
  assert.deepEqual([0, 1, 2, 5].map((n) => fuelNeed(stateWith({ old: 5, today: n }), D)), [150, 300, 480, 480]);
  assert.equal(fuelNeed(stateWith({ old: 2 }), D), 0);
  assert.ok(fuelNeed(stateWith({ old: 5, today: 9 }), '2020-01-01') <= 480, 'часы перевели назад');
});
test('топливо не спрашиваем: папин ключ, повтор, начатый урок, полный бак', () => {
  const empty = stateWith({ old: 5 });
  assert.equal(needsFuel(empty, 'Z5', D), true);
  assert.equal(needsFuel({ ...empty, settings: { ...empty.settings, unlockAll: true } }, 'Z5', D), false);
  assert.equal(needsFuel(empty, 'O1', D), false);
  assert.equal(needsFuel(setCurrent(empty, 'Z5', 3), 'Z5', D), false);
  assert.equal(needsFuel(addFuel(empty, 149), 'Z5', D), true);
  assert.equal(needsFuel(addFuel(empty, 150), 'Z5', D), false);
});
test('засчитывается игра, а не ожидание; не больше двух минут за игру', () => {
  assert.equal(creditSec({ score: null, elapsedSec: 60, micOk: true }), 0);
  assert.equal(creditSec({ score: 0.2, elapsedSec: 60, micOk: true }), 60);
  assert.equal(creditSec({ score: null, elapsedSec: 60, micOk: false }), 60);
  assert.equal(creditSec({ score: 1, elapsedSec: 900, micOk: true }), FUEL_STEP_MAX);
  assert.equal(creditSec({ score: 1, elapsedSec: NaN, micOk: true }), 0);
});
test('бак: мусор в файле не ломает, новый урок его опустошает, повтор старого — нет', () => {
  for (const sec of [-5, 'x', null]) assert.equal(parse(JSON.stringify({ schemaVersion: 1, fuel: { sec } })).fuel.sec, 0);
  assert.equal(parse('{"schemaVersion":1}').fuel.sec, 0);
  const s = addFuel(stateWith({ old: 5 }), 200);
  assert.equal(parse(serialize(s)).fuel.sec, 200);
  assert.equal(completeLesson(s, 'Z5', 3, D).fuel.sec, 0);
  assert.equal(completeLesson(s, 'O1', 3, D).fuel.sec, 200);
});

const IDS = ['K4', 'K5', 'K6', 'Z1', 'Z2', 'Z3', 'Z4'];
const lessons = Object.fromEntries(IDS.map((id) => [id, lesson(id)]));
const played = () => { let s = emptyState(); for (const id of IDS) s = completeLesson(s, id, 3, '2026-12-13'); return s; };
test('набор: только знакомое, соседние игры разные, в конце песня; шаги годятся для плеера', () => {
  for (let seed = 0; seed < 6; seed++) {
    const r = buildFuelRun(played(), { lessons, dateISO: D, seed, lines: common.fuel });
    assert.ok(r.length >= 2 && r.length <= 3, `${r.length}`);
    for (let i = 1; i < r.length; i++) assert.notEqual(r[i].type, r[i - 1].type);
    assert.equal(r.at(-1).type, 'song');
    const taught = new Set(['1-0', '2-0', '3-0', '4-0', '5-0', '6-0', ...IDS.flatMap((id) => lessons[id].steps.filter((x) => x.type === 'melt').flatMap((x) => x.targets))]);
    for (const m of r.filter((x) => x.type === 'melt')) { assert.ok(m.targets.every((t) => taught.has(t)), m.targets.join()); assert.equal(m.hints, 'fade'); }
    assert.ok(r.every((x) => x._fuel && x.prompt?.id && x.prompt?.text));
    const id = 't99', steps = r.map(({ _fuel, ...x }, k) => ({ ...x, block: 'game', prompt: { id: `${id}-${k}`, text: x.prompt.text } }));
    assert.deepEqual(validateTrainings({ trainings: [{ id, title: 'Т', icon: '⛽', unlockAfter: null, minutes: 3, steps }] }).filter((e) => !/minutes|минут/.test(e)), []);
  }
});
test('слабая нота попадает в набор, любимая песня — в первый набор дня', () => {
  let s = played(); for (const sf of ['2-1', '2-3', '1-3', '1-0', '2-0', '3-0', '4-0', '5-0', '6-0']) for (let i = 0; i < 6; i++) s = practice(s, `n:${sf}`, sf !== '1-3', D);
  s = { ...s, songs: { pozyvnye: { green: { accuracy: 0.7, tempo: 60, stars: 2 } }, elochka: { green: { accuracy: 0.95, tempo: 60, stars: 3 } } } };
  const r = buildFuelRun(s, { lessons, dateISO: D, seed: 0, lines: common.fuel });
  assert.ok(r.find((x) => x.type === 'melt').targets.includes('1-3')); assert.equal(r.at(-1).song, 'elochka');
});
test('нечего повторять — пустой набор, без падения', () => assert.deepEqual(buildFuelRun(emptyState(), { lessons: {}, dateISO: D, seed: 0, lines: common.fuel }), []));
test('какие навыки показывает шаг', () => {
  assert.deepEqual(stepSkills({ type: 'song', song: 'elochka', level: 'yellow', bars: [3, 4] }), ['s:elochka:yellow:3-4']);
  assert.deepEqual(stepSkills({ type: 'echo', patterns: ['ta ta', 'ti-ti ta'] }), ['r:ta ta', 'r:ti-ti ta']);
  assert.deepEqual(stepSkills({ type: 'rhythm', pattern: 'ta ta ta-a' }), ['r:ta ta ta-a']);
  assert.deepEqual(stepSkills({ type: 'say' }), []);
});

const NEW = { R6: { steps: [{ type: 'rhythm', pattern: 'ta ti-ti ta ta', meter: 4, tempo: 70, ways: ['listen', 'clap', 'string'], string: 1, strict: true, prompt: { id: 'R6-1', text: 'а' } }] }, N1: { steps: [{ type: 'meteors', targets: ['1-0', '1-1', '1-3'], rounds: 8, fallSec: 10, label: 'note', prompt: { id: 'N1-1', text: 'а' } }] }, C3: { steps: [{ type: 'chord', chords: ['Em', 'C'], parts: ['shape', 'change'], changes: 8, prompt: { id: 'C3-1', text: 'а' } }] } };
test('новые игры приходят в топливо по мере учёбы: ритм вместо эха, метеориты вместо льда, смена аккордов', () => {
  const all = { ...lessons, ...NEW }; let s = played(); for (const id of Object.keys(NEW)) s = completeLesson(s, id, 3, '2026-12-14');
  const runs = Array.from({ length: 12 }, (_, seed) => buildFuelRun(s, { lessons: all, dateISO: D, seed, lines: common.fuel })), types = new Set(runs.flat().map((g) => g.type));
  for (const t of ['melt', 'meteors', 'rhythm', 'echo', 'chord', 'song']) assert.ok(types.has(t), t);
  for (const r of runs) { assert.ok(r.length >= 2 && r.length <= 3); assert.equal(r.at(-1).type, 'song'); assert.equal(new Set(r.map((g) => g.type)).size, r.length);
    const id = 't99', steps = r.map(({ _fuel, ...x }, k) => ({ ...x, block: 'game', prompt: { id: `${id}-${k}`, text: x.prompt.text } })); assert.deepEqual(validateTrainings({ trainings: [{ id, title: 'Т', icon: '⛽', unlockAfter: null, minutes: 3, steps }] }), []); }
  const rh = runs.flat().find((g) => g.type === 'rhythm'); assert.deepEqual(rh.ways, ['string']); assert.equal(rh.strict, undefined, 'в заправке без строгости');
  const ch = runs.flat().find((g) => g.type === 'chord'); assert.deepEqual([ch.parts, ch.changes], [['change'], 8]);
  const before = buildFuelRun(played(), { lessons: all, dateISO: D, seed: 1, lines: common.fuel }); assert.ok(before.every((g) => !['rhythm', 'meteors', 'chord'].includes(g.type)), 'чего не проходили — нет');
});

// ---------- независимая проверка 17.12 ----------
const ALL = JSON.parse(readFileSync(new URL('../app/content/planets.json', import.meta.url), 'utf8')).order;
const upTo = (id) => { const ids = ALL.slice(0, ALL.indexOf(id)); let s = emptyState(); for (const x of ids) s = completeLesson(s, x, 3, '2026-12-13'); return { s, lessons: Object.fromEntries(ids.map((x) => [x, lesson(x)])) }; };
test('толстые струны по именам не спрашиваем: их имён в игре «вспомни сам» ребёнок не учил', () => {
  for (const at of ['Z5', 'R4', 'P2']) { let { s, lessons } = upTo(at); for (let seed = 0; seed < 8; seed++) for (const g of buildFuelRun(s, { lessons, dateISO: D, seed, lines: common.fuel }).filter((x) => ['melt', 'meteors'].includes(x.type))) { assert.ok(g.targets.length && g.targets.every((t) => /^[123]-/.test(t)), `${at}: ${g.targets}`); for (const t of g.targets) s = practice(s, `n:${t}`, true, D); } }
});
test('песни новых планет приходят в заправку, без концертов и «Жду»', () => {
  let { s, lessons } = upTo('P5'); const seen = new Set();
  for (let seed = 0; seed < 24; seed++) { const g = buildFuelRun(s, { lessons, dateISO: D, seed, lines: common.fuel }).at(-1); assert.equal(g.type, 'song'); assert.ok(!g.concert && !g.listenOnly && g.practice !== 'wait'); seen.add(g.song); for (const id of stepSkills(g)) s = practice(s, id, true, D); }
  assert.ok(['luna', 'oda', 'zvezda', 'saints', 'ogonki'].filter((x) => seen.has(x)).length >= 3, [...seen].join());
});
