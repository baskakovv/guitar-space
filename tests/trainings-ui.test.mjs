import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysWord, dayBadge, lockText, recordText, trainingCards, trainingParams, dayParams, recordParams, settleTrainings } from '../app/js/ui/trainings-logic.js';
import { emptyState, recordTraining } from '../app/js/store/progress.js';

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
