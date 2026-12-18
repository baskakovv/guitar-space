// Репетиционная: уровни ритма для Фёдора и папы, дуэль (core/rhythm-hall.js, ui/rhythm-hall.js, content/rhythms.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, textOf, findAll, byLabel } from './fixtures/fake-dom.mjs';
import { parseRhythm, wagons, countWords } from '../app/js/core/rhythm.js';
import { validateLesson } from '../app/js/core/lesson.js';
import { isOpen, levelStep, duel, duelPattern, vocabOf } from '../app/js/core/rhythm-hall.js';
import * as P from '../app/js/store/progress.js';
fakeDom();
const { hallRun, registerRhythmHall } = await import('../app/js/ui/rhythm-hall.js');
const { createTrain } = await import('../app/js/ui/rhythm-train.js');

const read = (f) => JSON.parse(readFileSync(new URL(`../app/content/${f}`, import.meta.url), 'utf8'));
const R = read('rhythms.json'), common = read('common.json');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 1500) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('не дождались'); await tick(5); } };
const has = (n, c) => String(n.className).split(' ').includes(c);
const cls = (el, c) => findAll(el, (n) => String(n.className).split(' ').includes(c));

test('12 уровней капитана и 16 папиных: каждый рисунок разбирается, id не повторяются, соседние рисунки разные', () => {
  assert.deepEqual([R.kid.length, R.dad.length], [12, 16]); assert.equal(new Set([...R.kid, ...R.dad].map((l) => l.id)).size, 28);
  for (const who of ['kid', 'dad']) R[who].forEach((l, i) => { const p = parseRhythm(l.pattern, { meter: l.meter }); assert.ok(p.bars <= 4 && l.title && l.tempo >= 50 && l.tempo <= 110, l.id); assert.notEqual(`${l.pattern}${l.tempo}`, `${R[who][i - 1]?.pattern}${R[who][i - 1]?.tempo}`); });
});
test('у папы есть всё обещанное: восьмые, пауза на раз, точка, счёт на три, синкопа, рисунок боя', () => {
  const all = R.dad.map((l) => l.pattern); for (const t of ['ti-ti', 'ta.ti', 'ti-ta-ti', 'sh-ti']) assert.ok(all.some((p) => p.split(' ').includes(t)), t);
  assert.ok(all.some((p) => p.startsWith('sh '))); assert.ok(R.dad.some((l) => l.meter === 3)); assert.ok(all.at(-1).includes('ta ti-ti sh-ti ti-ti'));
  assert.ok(R.kid.every((l) => !/sh-ti|ti-ta-ti/.test(l.pattern)), 'капитану синкопы рано');
});
test('синкопа и пауза в полдоли: доли, счёт вслух, вагоны', () => {
  const p = parseRhythm('ti-ta-ti ta sh-ti'); assert.deepEqual(p.onsets, [0, 0.5, 1.5, 2, 3.5]); assert.deepEqual(countWords(p), ['раз', 'и', 'и', 'три', 'и']);
  assert.deepEqual(wagons(p)[1].parts, [{ note: 1, dur: 0.5, rest: false, from: 0 }, { note: 2, dur: 0.5, rest: false }]);
  const t = createTrain(p); assert.equal(cls(t.el, 'beam').length, 0, 'восьмая и четверть — не пара восьмых'); assert.equal(cls(t.el, 'rt-part').length, 7);
  assert.equal(cls(createTrain(parseRhythm('ti-ti ti-ti ti-ti ti-ti')).el, 'beam').length, 4);
});
test('каждый уровень — годный шаг: капитан мягко, папа строго', () => {
  for (const who of ['kid', 'dad']) for (const l of R[who]) {
    const step = levelStep(who, l, common.hall); assert.deepEqual(validateLesson({ id: 'K1', title: 'x', planet: 'K', steps: [step, { type: 'finish' }] }, { songs: new Map() }).filter((e) => /rhythm/.test(e) && !/должен начинаться|неизвестный блок/.test(e)), [], l.id);
    assert.equal(Boolean(step.strict), who === 'dad'); assert.equal(step.ways[0], 'listen'); assert.ok(step.ways.includes('tap'));
  }
});
test('уровень открывается после двух звёзд на предыдущем, «открыть всё» — сразу', () => {
  let s = P.emptyState(); assert.deepEqual([0, 1, 2].map((i) => isOpen(s, 'kid', R.kid, i)), [true, false, false]);
  s = P.recordRhythm(s, 'kid', R.kid[0].id, 0.5); assert.equal(isOpen(s, 'kid', R.kid, 1), false);
  s = P.recordRhythm(s, 'kid', R.kid[0].id, 0.7); assert.deepEqual([1, 2].map((i) => isOpen(s, 'kid', R.kid, i)), [true, false]); assert.equal(isOpen(s, 'dad', R.dad, 1), false);
  assert.equal(isOpen({ ...s, settings: { ...s.settings, unlockAll: true } }, 'kid', R.kid, 11), true);
});
test('рекорд только растёт; папин не трогает капитана, тренировки, звёзды и кепки', () => {
  let s = P.recordRhythm(P.emptyState(), 'kid', 'r01', 0.9); s = P.recordRhythm(s, 'kid', 'r01', 0.2); assert.deepEqual(s.rhythm.kid.r01, { best: 0.9, stars: 3 });
  const d = P.recordRhythm(s, 'dad', 'd01', 0.65); assert.deepEqual(d.rhythm.dad, { d01: { best: 0.65, stars: 2 } }); assert.deepEqual({ ...d, rhythm: 0 }, { ...s, rhythm: 0 }); assert.equal(d.rhythm.kid, s.rhythm.kid);
  assert.equal(P.recordRhythm(s, 'dad', 'd01', null), s); assert.equal(P.recordRhythm(s, 'cat', 'd01', 1), s); assert.equal(P.trainingStars(d), P.trainingStars(s));
});
test('поля переживают сохранение; мусор отброшен; старый файл без ритма читается', () => {
  const s = P.recordRhythm(P.recordRhythm(P.emptyState(), 'kid', 'r01', 0.9), 'dad', 'd01', 0.65); assert.deepEqual(P.parse(P.serialize(s)).rhythm, s.rhythm);
  const raw = JSON.parse(P.serialize(s)); raw.rhythm = { kid: { r01: { best: 7, stars: 99 }, r02: 5, __proto__x: { best: 'a' } }, dad: 3 }; assert.deepEqual(P.parse(JSON.stringify(raw)).rhythm, { kid: { r01: { best: 1, stars: 3 } }, dad: {} });
  delete raw.rhythm; assert.deepEqual(P.parse(JSON.stringify(raw)).rhythm, { kid: {}, dad: {} });
});
test('дуэль: ходы чередуются, у каждого свой рисунок, после четырёх кругов — итог', () => {
  const d = duel({ rounds: 4, levels: R }), seen = []; let t; while ((t = d.turn())) { assert.equal(d.winner(), null); seen.push(t); d.add(t.who === 'kid' ? 0.9 : 0.8); }
  assert.deepEqual(seen.map((x) => x.who), ['kid', 'dad', 'kid', 'dad', 'kid', 'dad', 'kid', 'dad']); assert.deepEqual(seen.map((x) => x.round), [1, 1, 2, 2, 3, 3, 4, 4]);
  assert.equal(new Set(seen.map((x) => x.level.id)).size, 8); assert.equal(d.winner(), 'kid'); d.add(1); assert.equal(d.turn(), null);
});
test('дуэль: в каждом круге новый ритм из «слов» открытых уровней игрока, два такта, начинается со звука', () => {
  const levels = { kid: R.kid.slice(0, 2), dad: R.dad.slice(0, 3) };
  const d = duel({ rounds: 4, levels, seed: 7 }), seen = []; let t; while ((t = d.turn())) { seen.push(t); d.add(0.5); }
  for (const w of ['kid', 'dad']) {
    const mine = seen.filter((x) => x.who === w), known = vocabOf(levels[w]), words = known.length < 3 ? [...known, 'ta', 'sh', 'ta-a'] : known; // мало слов — в запасе пауза и долгая нота
    assert.equal(new Set(mine.map((x) => x.level.pattern)).size, 4, `${w}: рисунки не повторяются`);
    for (const x of mine) {
      const p = parseRhythm(x.level.pattern, { meter: 4 });
      assert.equal(p.bars, 2); assert.equal(p.notes[0].rest, false);
      assert.ok(x.level.pattern.split(' ').every((tok) => words.includes(tok)), `${x.level.pattern} ⊄ ${words}`);
      assert.equal(x.level.meter, 4); assert.ok(x.level.tempo > 0);
    }
  }
});
test('слова уровней и рисунок дуэли: один и тот же «случай» — один и тот же рисунок', () => {
  assert.deepEqual(vocabOf([{ pattern: 'ta ta sh ta' }, { pattern: 'ta-a ti-ti ta' }]).sort(), ['sh', 'ta', 'ta-a', 'ti-ti']);
  const rnd = () => { let x = 3; return () => (x = (x * 48271) % 2147483647) / 2147483647; };
  assert.equal(duelPattern(['ta', 'ti-ti', 'sh'], rnd()), duelPattern(['ta', 'ti-ti', 'sh'], rnd()));
  assert.equal(parseRhythm(duelPattern(['ta-a-a-a', 'ta'], rnd())).bars, 2);
  assert.equal(duelPattern(['sh'], rnd()).split(' ')[0], 'ta'); // одни паузы — первая доля всё равно звучит
});
test('дуэль: меньше 3 % — ничья; ничего не сыграл — ноль; открыт один уровень — играем его', () => {
  const play = (a, b, o = {}) => { const d = duel({ rounds: 2, levels: R, ...o }); let t; while ((t = d.turn())) d.add(t.who === 'kid' ? a : b); return d; };
  assert.equal(play(0.8, 0.82).winner(), 'draw'); assert.equal(play(0.8, 0.83).winner(), 'dad'); assert.equal(play(null, 0.5).winner(), 'dad'); assert.deepEqual(play(null, 0.5).score(), { kid: 0, dad: 0.5 });
  assert.equal(play(1, 0, { levels: { kid: R.kid.slice(0, 1), dad: R.dad.slice(0, 1) } }).winner(), 'kid');
});

function makeApp() {
  let s = P.emptyState(); const said = [];
  return { said, silent: true, today: () => '2026-12-17', mic: { state: 'ok', on: () => () => {}, start() {} }, voice: { stop() {}, prefetch() {} },
    akkordiy: { pose() {}, say: async (l) => { said.push(l.id); }, clear() {}, show() {}, hide() {} }, audio: { synth: { chime() {}, cancel() {} } },
    progress: { get: () => s, update: (f) => { s = f(s); } }, content: { common, rhythms: R } };
}
function open(app, { scores = [1], left = false } = {}) {
  const games = [], el = document.createElement('section'), went = [];
  const play = async (id, o) => { games.push(o); return left ? { left: true } : { left: true, finished: true, scores: [scores[(games.length - 1) % scores.length]] }; }; // как настоящий плеер
  return { el, games, went, p: hallRun(el, {}, app, { play, go: (...a) => went.push(a), pause: 0 }) };
}
test('экран: 12 карточек капитана, закрытая не запускается; сыгранная даёт звёзды и открывает следующую', async () => {
  const app = makeApp(), t = open(app); await tick(5); let cards = cls(t.el, 'rh-card'); assert.equal(cards.length, 12); assert.equal(cards.filter((c) => has(c, 'off')).length, 11);
  cards[3].click(); await tick(5); assert.equal(t.games.length, 0); assert.ok(app.said.includes('C-hall-locked'));
  cards[0].click(); await until(() => app.progress.get().rhythm.kid[R.kid[0].id]); await tick(5); cards = cls(t.el, 'rh-card'); assert.equal(has(cards[1], 'off'), false); assert.ok(textOf(cards[0]).includes('★★★')); assert.equal(t.games[0].guest, false); assert.ok(app.said.includes('C-hall-up'));
});
test('папина вкладка: 16 карточек, играет гостем; ушли с уровня — рекорда нет', async () => {
  const app = makeApp(), t = open(app, { scores: [0.7] }); await tick(5); byLabel(t.el, 'Папа').click(); const cards = cls(t.el, 'rh-card'); assert.equal(cards.length, 16);
  cards[0].click(); await until(() => app.progress.get().rhythm.dad[R.dad[0].id]); assert.equal(t.games[0].guest, true); assert.deepEqual(app.progress.get().rhythm.kid, {}); await tick(5); assert.equal(cls(t.el, 'rh-card').length, 16, 'остались на папиной вкладке');
  const b = makeApp(), u = open(b, { left: true }); await tick(5); cls(u.el, 'rh-card')[0].click(); await tick(10); assert.deepEqual(b.progress.get().rhythm, { kid: {}, dad: {} });
});
test('дуэль на экране: 8 ходов по кнопке «Готов», в конце победитель, рекорды и умения не меняются', async () => {
  const app = makeApp(), before = app.progress.get(), t = open(app, { scores: [1, 0.5] }); await tick(5); byLabel(t.el, 'Дуэль').click();
  for (let i = 0; i < 8; i++) { await until(() => byLabel(t.el, 'Готов')); byLabel(t.el, 'Готов').click(); await until(() => t.games.length === i + 1); }
  await until(() => app.said.includes('C-hall-win-kid')); assert.ok(byLabel(t.el, 'Ещё раз')); assert.equal(app.progress.get(), before); assert.ok(t.games.every((g) => g.guest && g.inline.steps[0].quick && g.inline.steps[0].ways.join() === 'listen,any')); // дуэль: как удобно — струна, хлопки или экран
  assert.deepEqual(t.games.map((g) => Boolean(g.inline.steps[0].strict)), [false, true, false, true, false, true, false, true]);
});
test('ушли с экрана во время дуэли — ничего не продолжается', async () => {
  const app = makeApp(), ac = new AbortController(), el = document.createElement('section'); let n = 0;
  hallRun(el, { tab: 'duel' }, app, { play: async () => { n++; ac.abort(); return { left: true, scores: [] }; }, go() {}, pause: 0, signal: ac.signal });
  await until(() => byLabel(el, 'Готов')); byLabel(el, 'Готов').click(); await tick(30); assert.equal(n, 1); assert.equal(byLabel(el, 'Готов'), undefined);
});
test('экран зарегистрирован', () => { assert.equal(typeof registerRhythmHall, 'function'); assert.match(readFileSync(new URL('../app/js/main.js', import.meta.url), 'utf8'), /registerRhythmHall\(\)/); });
test('дуэль у новичка: открыт один уровень «та» — круги всё равно разные (пауза и долгая нота в запасе)', () => {
  const one = R.kid.slice(0, 1); assert.deepEqual(vocabOf(one), ['ta']);
  const d = duel({ rounds: 4, levels: { kid: one, dad: R.dad.slice(0, 1) }, seed: 3 }), mine = []; let t;
  while ((t = d.turn())) { if (t.who === 'kid') mine.push(t.level.pattern); d.add(0.5); }
  assert.equal(new Set(mine).size, 4, mine.join(' | '));
});
