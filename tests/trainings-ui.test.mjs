import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysWord, dayBadge, lockText, recordText, trainingCards, trainingParams, dayParams, recordParams, settleTrainings, afterTrainingRun, shelfCaps } from '../app/js/ui/trainings-logic.js';
import { emptyState, recordTraining, TRAINING_CAPS } from '../app/js/store/progress.js';

const T = (id, unlockAfter = null, steps = [{ type: 'pulse', block: 'game' }]) => ({ id, title: `Т ${id}`, icon: '🎸', unlockAfter, minutes: 2, steps });
const trainings = [T('t01', 'K3'), T('t02', 'K3'), T('t03', 'K4'), T('t04', 'K3')];
const withDone = (s, ...ids) => ({ ...s, done: Object.fromEntries(ids.map((i) => [i, { stars: 3 }])) });

test('склонение дней и бейдж', () => {
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25].map(daysWord), ['день', 'дня', 'дней', 'дней', 'дней', 'день', 'дня', 'дней']);
  assert.equal(dayBadge(3), '🔥 3 дня с гитарой');
});
test('тексты замка и рекорда', () => {
  assert.equal(lockText('K4'), '🔒 после К4');
  assert.equal(lockText('Z3'), '🔒 после З3');
  assert.equal(recordText(undefined), '');
  assert.equal(recordText({ plays: 2, best: 0.92, tempo: 60 }), '92 % · ♩ = 60');
  assert.equal(recordText({ plays: 1, best: 0.5, tempo: 0 }), '50 %');
});
test('карточки: замок, звёзды, «Записать» только при 3★', () => {
  let s = withDone(emptyState(), 'K3');
  s = recordTraining(s, 't01', { stars: 3, accuracy: 0.92, tempo: 60, dateISO: '2026-12-13' }).state;
  s = recordTraining(s, 't02', { stars: 2, accuracy: 0.7, tempo: 0, dateISO: '2026-12-13' }).state;
  const [a, b, c] = trainingCards(s, trainings);
  assert.deepEqual([a.open, a.starsText, a.record, a.canRecord, a.lock], [true, '★★★', '92 % · ♩ = 60', true, '']);
  assert.deepEqual([b.starsText, b.canRecord], ['★★☆', false]);
  assert.deepEqual([c.open, c.lock, c.canRecord, c.starsText], [false, '🔒 после К4', false, '☆☆☆']);
});
test('inline-параметры: одна тренировка, день и запись', () => {
  const p = trainingParams(trainings[0]);
  assert.equal(p.lessonId, 'T-t01'); assert.equal(p.training, 't01'); assert.equal(p.inline.id, 'T-t01');
  assert.equal(p.inline.steps[0]._training, 't01');
  const s = withDone(emptyState(), 'K3');
  const d = dayParams(s, trainings, '2026-12-13');
  assert.equal(d.day.length, 3);
  assert.equal(d.inline.steps.length, 3);
  assert.deepEqual(d.inline.steps.map((x) => x._training), d.day);
  assert.equal(dayParams(emptyState(), trainings, '2026-12-13'), null); // К3 не пройден — открытых нет
  const r = recordParams(trainings[0], { id: 'C-train-record', text: 'x' });
  assert.equal(r.inline.steps.length, 1);
  assert.deepEqual([r.inline.steps[0].type, r.inline.steps[0].seconds, r.inline.steps[0].prompt.id], ['record', 35, 'C-train-record']);
});
test('settle: тренировка без песни получает запись и день; записанная песней — не считается дважды', () => {
  const s0 = withDone(emptyState(), 'K3');
  const steps = [{ _training: 't01' }, { _training: 't02' }, { _training: 't02' }];
  const played = recordTraining(s0, 't01', { stars: 2, accuracy: 0.7, tempo: 50, dateISO: '2026-12-13' }).state; // как это делает шаг song
  const r = settleTrainings(played, { ids: ['t01', 't02'], steps, scores: [1, 1, 0.5], playsBefore: {}, dateISO: '2026-12-13' });
  assert.equal(r.state.trainings.t01.plays, 1);   // не тронута
  assert.equal(r.state.trainings.t01.stars, 2);
  assert.equal(r.state.trainings.t02.plays, 1);
  assert.equal(r.state.trainings.t02.stars, 2);   // среднее оценок 0,75 → 2★
  assert.deepEqual(r.state.days, ['2026-12-13']);
});

test('версия: суффикс кеша akkordiy-*, иначе «—»', async () => {
  const { versionText } = await import('../app/js/ui/dad.js');
  assert.equal(await versionText(async () => ['other', 'akkordiy-a1b2c3d4e5']), 'a1b2c3d4e5');
  assert.equal(await versionText(async () => ['other']), '—');
  assert.equal(await versionText(() => { throw new Error('x'); }), '—');
  assert.equal(await versionText(() => undefined), '—');
});

// ---- обвязка inlineScreen: playsBefore, settle, dayDone, capNew (с подменой прогресса)
const fakeApp = (state) => { let st = state; return { today: () => '2026-12-13', progress: { get: () => st, update: (fn) => { st = fn(st); } } }; };
const song = (id) => ({ type: 'song', _training: id });
const pulse = (id) => ({ type: 'pulse', _training: id });
const base = () => withDone(emptyState(), 'K3');

test('settle: только null-оценки (Дальше без игры, пропуск, сбой) — ни звёзд, ни дня, ни кепок', () => {
  const app = fakeApp(base());
  const params = { training: 't01', inline: { steps: [pulse('t01'), pulse('t01')] } };
  const out = afterTrainingRun(app, params, { finished: true, scores: [null, null] }, { t01: 0 });
  assert.deepEqual(out, { dayDone: false, capNew: false });
  assert.deepEqual(app.progress.get().trainings ?? {}, {});
  assert.deepEqual(app.progress.get().days, []);
  assert.deepEqual(app.progress.get().rewards, []);
});
test('inline: песня уже записала сама — повторной записи и чужих звёзд нет, даже с null-оценкой', () => {
  const s = recordTraining(base(), 't01', { stars: 2, accuracy: 0.7, tempo: 50, dateISO: '2026-12-13' }).state; // как шаг song
  const app = fakeApp(s);
  afterTrainingRun(app, { training: 't01', inline: { steps: [song('t01')] } }, { finished: true, scores: [null] }, { t01: 0 });
  assert.equal(app.progress.get().trainings.t01.plays, 1);
  assert.equal(app.progress.get().trainings.t01.stars, 2);
  const app2 = fakeApp(base()); // песня упала (нет записи): песенную тренировку не пишем
  afterTrainingRun(app2, { training: 't01', inline: { steps: [song('t01')] } }, { finished: true, scores: [1] }, { t01: 0 });
  assert.equal(app2.progress.get().trainings?.t01, undefined);
});
test('inline: тренировка без песни с настоящей оценкой пишется (звёзды по оценке, день)', () => {
  const app = fakeApp(base());
  const out = afterTrainingRun(app, { training: 't02', inline: { steps: [pulse('t02')] } }, { finished: true, scores: [0.5] }, { t02: 0 });
  assert.equal(app.progress.get().trainings.t02.stars, 1);
  assert.deepEqual(app.progress.get().days, ['2026-12-13']);
  assert.equal(out.dayDone, false);
});
test('день: все три дошли до конца — dayDone и кепка за 10★; ушли на середине — ничего', () => {
  let s = base();
  for (const id of ['t10', 't11', 't12', 't13']) s = recordTraining(s, id, { stars: 3, accuracy: 1, tempo: 0, dateISO: '2026-12-01' }).state; // 12★
  const steps = [pulse('t01'), pulse('t02'), pulse('t03')];
  const app = fakeApp(s);
  const out = afterTrainingRun(app, { day: ['t01', 't02', 't03'], inline: { steps } }, { finished: true, scores: [1, 1, 1] }, {});
  assert.deepEqual(out, { dayDone: true, capNew: true }); // 12 + 9 = 21★ → зелёная и бирюзовая
  assert.ok(app.progress.get().rewards.includes('cap-green'));
  const half = fakeApp(base());
  const o2 = afterTrainingRun(half, { day: ['t01', 't02', 't03'], inline: { steps } }, { left: true, finished: false, scores: [1, undefined, undefined] }, {});
  assert.deepEqual(o2, { dayDone: false, capNew: false });
  assert.deepEqual(half.progress.get().trainings ?? {}, {});
});
test('полка: подписи всех четырёх кепок тренировок из TRAINING_CAPS, не сырой id', () => {
  const caps = shelfCaps([{ id: 'cap-red', label: 'Красная кепка' }], TRAINING_CAPS.map((c) => c[1]), TRAINING_CAPS);
  assert.deepEqual(caps.map((c) => c.label), ['Красная кепка', 'Зелёная кепка', 'Бирюзовая кепка', 'Фиолетовая кепка', 'Радужная кепка']);
});

test('день без настоящих оценок (одни «Дальше»): dayDone нет, звона нет', () => {
  const app = fakeApp(base());
  const steps = [pulse('t01'), pulse('t02'), pulse('t03')];
  const out = afterTrainingRun(app, { day: ['t01', 't02', 't03'], inline: { steps } }, { finished: true, scores: [null, null, null] }, {});
  assert.deepEqual(out, { dayDone: false, capNew: false });
});
test('pinDay: набор дня закрепляется и не меняется после игры из сетки', async () => {
  const { pinDay } = await import('../app/js/ui/trainings-logic.js');
  const ts = ['t01', 't02', 't03', 't04', 't05', 't06'].map((id) => ({ id, unlockAfter: null, steps: [] }));
  const app = fakeApp(base());
  pinDay(app, ts);
  const first = dayParams(app.progress.get(), ts, '2026-12-13').day;
  assert.equal(app.progress.get().dayPick.date, '2026-12-13');
  const out = ts.map((t) => t.id).filter((id) => !first.includes(id))[0];
  app.progress.update((st) => recordTraining(st, out, { stars: 0, accuracy: 0.1, tempo: 0, dateISO: '2026-12-13' }).state);
  pinDay(app, ts);
  assert.deepEqual(dayParams(app.progress.get(), ts, '2026-12-13').day, first);
});
