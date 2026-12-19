import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, completeLesson, isUnlocked, nextLesson, setCurrent,
  planetDone, akkordiyLevel, serialize, parse, load, save,
} from '../app/js/store/progress.js';

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}

const order = ['K1', 'K2', 'K3'];
test('копилка: два урока в один день = один день', () => {
  let s = completeLesson(emptyState(), 'K1', 3, '2026-12-14'); s = completeLesson(s, 'K2', 2, '2026-12-14');
  assert.deepEqual(s.days, ['2026-12-14']); assert.equal(s.xp, 50);
});
test('повтор не уменьшает звёзды и даёт xp только за улучшение', () => {
  let s = completeLesson(emptyState(), 'K1', 2, '2026-12-14'); s = completeLesson(s, 'K1', 1, '2026-12-15');
  assert.equal(s.done.K1.stars, 2); assert.equal(s.xp, 20); assert.equal(s.done.K1.times, 2); assert.equal(s.days.length, 2);
  s = completeLesson(s, 'K1', 3, '2026-12-16'); assert.equal(s.xp, 30);
});
test('порядок и папин ключ', () => {
  const s = emptyState(); assert.ok(isUnlocked(s, 'K1', order)); assert.ok(!isUnlocked(s, 'K2', order));
  assert.ok(isUnlocked({ ...s, settings: { ...s.settings, unlockAll: true } }, 'K3', order));
  assert.equal(nextLesson(completeLesson(s, 'K1', 1, '2026-12-14'), order), 'K2');
});
test('прерванный урок продолжается и очищается после завершения', () => {
  let s = setCurrent(emptyState(), 'K2', 5); assert.deepEqual(s.current, { lessonId: 'K2', step: 5, scores: [] });
  s = completeLesson(s, 'K2', 3, '2026-12-14'); assert.equal(s.current, null);
});
test('экспорт/импорт', () => { const s = completeLesson(emptyState(), 'K1', 3, '2026-12-14'); assert.deepEqual(parse(serialize(s)), s);
  assert.throws(() => parse('{"foo":1}'), /не файл прогресса/); });
test('битое хранилище не роняет приложение', () => { const st = fakeStorage({ 'akkordiy:progress': '{oops' }); assert.deepEqual(load(st), emptyState()); const k = JSON.parse(st.getItem('akkordiy:progress:broken-index'))[0]; assert.equal(st.getItem(`akkordiy:progress:broken-${k}`), '{oops'); });
test('уровень', () => assert.deepEqual(akkordiyLevel(250), { level: 3, into: 50, need: 100 }));

test('чистота: вход не мутируется', () => {
  const s = emptyState(); const snap = JSON.stringify(s);
  completeLesson(s, 'K1', 3, '2026-12-14'); setCurrent(s, 'K1', 1);
  assert.equal(JSON.stringify(s), snap);
});
test('звёзды ограничены 1..3', () => {
  assert.equal(completeLesson(emptyState(), 'K1', 0, '2026-12-14').done.K1.stars, 1);
  assert.equal(completeLesson(emptyState(), 'K1', 9, '2026-12-14').done.K1.stars, 3);
});
test('planetDone', () => {
  const p = { lessons: ['K1', 'K2'] };
  let s = completeLesson(emptyState(), 'K1', 1, '2026-12-14');
  assert.ok(!planetDone(s, p)); s = completeLesson(s, 'K2', 1, '2026-12-14'); assert.ok(planetDone(s, p));
});
test('parse дополняет недостающие поля; save/load round-trip', () => {
  const s = parse('{"schemaVersion":1,"xp":40}');
  assert.equal(s.xp, 40); assert.deepEqual(s.settings, emptyState().settings); assert.deepEqual(s.days, []);
  const st = fakeStorage(); const t = completeLesson(emptyState(), 'K1', 2, '2026-12-14');
  save(t, st); assert.deepEqual(load(st), t); assert.deepEqual(load(fakeStorage()), emptyState());
});

test('parse приводит поля неверного типа к безопасным, сохраняя хорошие', () => {
  const s = parse(JSON.stringify({
    schemaVersion: 1, done: null, days: 'x', rewards: 5, xp: -3, planetNames: [], current: { lessonId: 1 },
    settings: { unlockAll: 'yes', latencyMs: 'a', voiceVolume: 0.5 },
  }));
  assert.deepEqual(s.done, {}); assert.deepEqual(s.days, []); assert.deepEqual(s.rewards, []);
  assert.equal(s.xp, 0); assert.deepEqual(s.planetNames, {}); assert.equal(s.current, null);
  assert.deepEqual(s.settings, { unlockAll: false, latencyMs: 0, voiceVolume: 0.5, musicVolume: 1, tempoFactor: 1, fingerLegend: true, explainTaps: true, orchestraSolo: false, rhythmStrict: false, sessionMin: 15, headphones: false, aec: null, measuredLatencyMs: null, inputId: null, inputLabel: null });
  assert.doesNotThrow(() => completeLesson(s, 'K1', 2, '2026-12-14'));
});
test('parse: days только YYYY-MM-DD, звёзды в done зажаты в 1..3, мусорные записи отброшены', () => {
  const s = parse(JSON.stringify({
    schemaVersion: 1, days: ['2026-12-14', 'bad', 5, '2026-12-14'], xp: 30,
    done: { K1: { stars: 9, first: 'a', last: 'b', times: 2 }, K2: { stars: 0 }, K3: 7 },
  }));
  assert.deepEqual(s.days, ['2026-12-14']); assert.equal(s.xp, 30);
  assert.equal(s.done.K1.stars, 3); assert.equal(s.done.K2.stars, 1); assert.equal(s.done.K3, undefined);
});
test('load: хранилище с неверными типами не ломает completeLesson', () => {
  const st = fakeStorage({ 'akkordiy:progress': '{"schemaVersion":1,"done":null,"days":"x"}' });
  const s = load(st); assert.doesNotThrow(() => completeLesson(s, 'K1', 1, '2026-12-14'));
});

test('planetColors: пусто по умолчанию, round-trip, чужие значения отбрасываются', () => {
  assert.deepEqual(emptyState().planetColors, {});
  const s = { ...emptyState(), planetColors: { kosmodrom: '#3ddc84' } };
  assert.deepEqual(parse(serialize(s)), s);
  const bad = { ...emptyState(), planetColors: { a: '#3ddc84', b: 'red', c: 'url(x)', d: 5, e: '#12345' } };
  assert.deepEqual(parse(JSON.stringify(bad)).planetColors, { a: '#3ddc84' });
  const old = JSON.parse(serialize(emptyState())); delete old.planetColors;
  assert.deepEqual(parse(JSON.stringify(old)).planetColors, {});
});

test('current.scores: сохраняются, чистятся и переживают serialize/parse', () => {
  const s = setCurrent(emptyState(), 'K1', 4, [1, null, 0.5, 'x', NaN, 7]);
  assert.deepEqual(s.current.scores, [1, null, 0.5, null, null, 1]);
  const back = parse(serialize(s));
  assert.deepEqual(back.current, { lessonId: 'K1', step: 4, scores: [1, null, 0.5, null, null, 1] });
});
test('current без scores (старый файл) читается как []', () => {
  const old = JSON.stringify({ schemaVersion: 1, current: { lessonId: 'K1', step: 2 } });
  assert.deepEqual(parse(old).current, { lessonId: 'K1', step: 2, scores: [] });
  const bad = JSON.stringify({ schemaVersion: 1, current: { lessonId: 'K1', step: 2, scores: 'zzz' } });
  assert.deepEqual(parse(bad).current.scores, []);
});
test('settings.tempoFactor: по умолчанию 1, допускается 0.8, мусор → 1', () => {
  assert.equal(emptyState().settings.tempoFactor, 1);
  const mk = v => parse(JSON.stringify({ ...emptyState(), settings: { tempoFactor: v } })).settings.tempoFactor;
  assert.equal(mk(0.8), 0.8); assert.equal(mk(1), 1); assert.equal(mk(0.3), 1); assert.equal(mk('x'), 1);
});

// ---- M9 / M11 / M12
function richStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
test('M9: latencyMs зажат в 0–300, имена планет — строки не длиннее 24', () => {
  const mk = (o) => parse(JSON.stringify({ schemaVersion: 1, ...o }));
  assert.equal(mk({ settings: { latencyMs: 5000 } }).settings.latencyMs, 300);
  assert.equal(mk({ settings: { latencyMs: -40 } }).settings.latencyMs, 0);
  assert.equal(mk({ settings: { latencyMs: 120 } }).settings.latencyMs, 120);
  const names = mk({ planetNames: { a: 'x'.repeat(100), b: 42, c: { evil: 1 }, d: null, e: 'Лунa' } }).planetNames;
  assert.equal(names.a.length, 24); assert.equal(names.b, '42'); assert.equal(names.e, 'Лунa');
  assert.ok(!('c' in names) && !('d' in names));
});
test('M11: вторая порча не стирает первую копию; хранится не больше трёх', () => {
  const st = richStorage();
  for (let i = 1; i <= 5; i++) { st.m.set('akkordiy:progress', `{bad${i}`); load(st); }
  const keys = [...st.m.keys()].filter((k) => k.startsWith('akkordiy:progress:broken-') && !k.endsWith('index'));
  assert.equal(keys.length, 3);
  assert.deepEqual(keys.map((k) => st.m.get(k)).sort(), ['{bad3', '{bad4', '{bad5']);
  assert.equal(JSON.parse(st.m.get('akkordiy:progress:broken-index')).length, 3);
});
test('M11: тот же испорченный файл при повторной загрузке не плодит копии; сбой удаления не теряет индекс', () => {
  const st = richStorage();
  st.m.set('akkordiy:progress', '{same');
  load(st); load(st); load(st);
  assert.equal(JSON.parse(st.m.get('akkordiy:progress:broken-index')).length, 1);
  const bad = richStorage(); bad.removeItem = () => { throw new Error('boom'); };
  for (let i = 1; i <= 5; i++) { bad.m.set('akkordiy:progress', `{b${i}`); load(bad); }
  assert.equal(JSON.parse(bad.m.get('akkordiy:progress:broken-index')).length, 3, 'индекс записан до удалений');
});
test('M12: unlockAll открывает любой id, даже неизвестный', () => {
  const s = { ...emptyState(), settings: { ...emptyState().settings, unlockAll: true } };
  assert.ok(isUnlocked(s, 'NOPE', order));
  assert.ok(!isUnlocked(emptyState(), 'NOPE', order));
});

// ---- тренировки (план 2026-12-13) ----
import {
  recordTraining, addDay, daysWithGuitar, trainingStars, TRAINING_CAPS, grantTrainingCaps,
  isTrainingOpen, trainingOfDay, markStringsChecked, stringsCheckedToday,
} from '../app/js/store/progress.js';

test('Review Focus 5: старый JSON без новых полей — значения по умолчанию, звёзды на месте', () => {
  const old = emptyState(); delete old.trainings; delete old.stringsCheckedDay; delete old.settings.measuredLatencyMs;
  old.done = { K1: { stars: 3, first: '2026-12-01', last: '2026-12-01', times: 1 } };
  const s = parse(JSON.stringify(old));
  assert.deepEqual(s.trainings, {});
  assert.equal(s.stringsCheckedDay, null);
  assert.equal(s.settings.measuredLatencyMs, null);
  assert.equal(s.done.K1.stars, 3);
  assert.equal(emptyState().settings.measuredLatencyMs, null);
});
test('parse: неверные типы новых полей → умолчания', () => {
  const bad = { ...emptyState(), trainings: [1], stringsCheckedDay: 5 };
  bad.settings = { ...bad.settings, measuredLatencyMs: 'x' };
  const s = parse(JSON.stringify(bad));
  assert.deepEqual(s.trainings, {}); assert.equal(s.stringsCheckedDay, null); assert.equal(s.settings.measuredLatencyMs, null);
  const ok = parse(JSON.stringify({ ...emptyState(), trainings: { t01: { stars: 2, best: 0.7, tempo: 50, plays: 3, last: '2026-12-14' }, bad: 5 }, stringsCheckedDay: '2026-12-14' }));
  assert.deepEqual(ok.trainings, { t01: { stars: 2, best: 0.7, tempo: 50, plays: 3, last: '2026-12-14' } });
  assert.equal(ok.stringsCheckedDay, '2026-12-14');
  assert.equal(parse(JSON.stringify({ ...emptyState(), settings: { ...emptyState().settings, measuredLatencyMs: 140 } })).settings.measuredLatencyMs, 140);
});
test('recordTraining: максимумы, рекорд и копилка дней', () => {
  let r = recordTraining(emptyState(), 't01', { stars: 2, accuracy: 0.7, tempo: 50, dateISO: '2026-12-14' });
  assert.deepEqual(r.state.trainings.t01, { stars: 2, best: 0.7, tempo: 50, plays: 1, last: '2026-12-14' });
  assert.equal(r.newRecord, false);                  // первая игра: сравнивать не с чем — рекорда нет
  assert.equal(recordTraining(emptyState(), 't01', { stars: 1, accuracy: 0.2, tempo: 40, dateISO: '2026-12-14' }).newRecord, false);
  assert.deepEqual(r.state.days, ['2026-12-14']);
  r = recordTraining(r.state, 't01', { stars: 1, accuracy: 0.5, tempo: 60, dateISO: '2026-12-14' });
  assert.equal(r.newRecord, false);                  // хуже, а ступень не засчитана (1★)
  assert.deepEqual(r.state.trainings.t01, { stars: 2, best: 0.7, tempo: 50, plays: 2, last: '2026-12-14' });
  assert.deepEqual(r.state.days, ['2026-12-14']);
  r = recordTraining(r.state, 't01', { stars: 2, accuracy: 0.6, tempo: 60, dateISO: '2026-12-15' });
  assert.equal(r.newRecord, true);                   // новая ступень темпа
  assert.equal(r.state.trainings.t01.tempo, 60);
  assert.equal(r.state.trainings.t01.best, 0.7);
  r = recordTraining(r.state, 't01', { stars: 3, accuracy: 0.9, tempo: 60, dateISO: '2026-12-16' });
  assert.equal(r.newRecord, true);
  assert.equal(r.state.trainings.t01.stars, 3);
  assert.equal(daysWithGuitar(r.state), 3);
  assert.deepEqual(addDay(r.state, '2026-12-16').days, r.state.days);
  assert.equal(addDay(r.state, '2026-12-17').days.length, 4);
});
test('кепки за звёзды тренировок: 9 → нет, 10 → зелёная, 45 → все четыре, без повторов', () => {
  const withStars = (n) => { const t = {}; for (let i = 0; i * 3 < n; i++) t[`t${i}`] = { stars: Math.min(3, n - i * 3), best: 0, tempo: 0, plays: 1, last: '' }; return { ...emptyState(), trainings: t }; };
  assert.equal(trainingStars(withStars(9)), 9);
  assert.deepEqual(grantTrainingCaps(withStars(9)).granted, []);
  const g10 = grantTrainingCaps(withStars(10));
  assert.deepEqual(g10.granted, [{ id: 'cap-green', label: 'Зелёная кепка' }]);
  assert.ok(g10.state.rewards.includes('cap-green'));
  assert.deepEqual(grantTrainingCaps(g10.state).granted, []);
  const g45 = grantTrainingCaps(withStars(45));
  assert.deepEqual(g45.granted.map(c => c.id), TRAINING_CAPS.map(c => c[1]));
  assert.equal(TRAINING_CAPS.length, 4);
  assert.deepEqual(grantTrainingCaps(g10.state).granted, []);
  assert.deepEqual(grantTrainingCaps({ ...withStars(20), rewards: ['cap-green'] }).granted.map(c => c.id), ['cap-turquoise']);
});
test('isTrainingOpen и trainingOfDay', () => {
  const T = (id, unlockAfter = null) => ({ id, unlockAfter });
  const ts = [T('t01'), T('t02', 'K1'), T('t03', 'K2'), T('t04'), T('t05'), T('t06')];
  let s = completeLesson(emptyState(), 'K1', 2, '2026-12-14');
  assert.equal(isTrainingOpen(s, ts[0]), true);
  assert.equal(isTrainingOpen(s, ts[1]), true);
  assert.equal(isTrainingOpen(s, ts[2]), false);
  assert.equal(isTrainingOpen({ ...s, settings: { ...s.settings, unlockAll: true } }, ts[2]), true);
  const a = trainingOfDay(s, ts, '2026-12-20');
  assert.deepEqual(a, trainingOfDay(s, ts, '2026-12-20'));
  assert.equal(a.length, 3);
  assert.ok(!a.includes('t03'));
  assert.ok(a.every(id => ['t01', 't02', 't04', 't05', 't06'].includes(id)));
  assert.equal(trainingOfDay(s, [T('t01'), T('t02')], '2026-12-20').length, 2);
  // меньше звёзд — раньше; давно игранные — раньше недавних
  const s2 = { ...s, trainings: {
    t01: { stars: 3, best: 1, tempo: 60, plays: 1, last: '2026-12-10' },
    t02: { stars: 1, best: 0.3, tempo: 0, plays: 1, last: '2026-12-12' },
    t04: { stars: 1, best: 0.3, tempo: 0, plays: 1, last: '2026-12-10' },
    t05: { stars: 2, best: 0.7, tempo: 40, plays: 1, last: '2026-12-01' },
  } };
  assert.deepEqual(trainingOfDay(s2, ts, '2026-12-20'), ['t06', 't04', 't02']);
});
test('trainingOfDay: набор остаётся тем же весь день, даже после игры', () => {
  const ts = ['t01', 't02', 't03', 't04', 't05', 't06'].map(id => ({ id, unlockAfter: null }));
  const s = emptyState();
  const before = trainingOfDay(s, ts, '2026-12-20');
  const played = recordTraining(s, before[0], { stars: 3, accuracy: 0.9, tempo: 60, dateISO: '2026-12-20' }).state;
  assert.deepEqual([...trainingOfDay(played, ts, '2026-12-20')].sort(), [...before].sort());
});
test('проверка струн: раз в день', () => {
  let s = emptyState();
  assert.equal(stringsCheckedToday(s, '2026-12-14'), false);
  s = markStringsChecked(s, '2026-12-14');
  assert.equal(stringsCheckedToday(s, '2026-12-14'), true);
  assert.equal(stringsCheckedToday(s, '2026-12-15'), false);
});

test('current хранит отпечаток fp; parse его сохраняет, у старого сохранения fp нет', () => {
  const s = setCurrent(emptyState(), 'K4', 3, [1], '12:K4-05');
  assert.equal(s.current.fp, '12:K4-05');
  assert.equal(parse(JSON.stringify(s)).current.fp, '12:K4-05');
  assert.equal(parse(JSON.stringify({ schemaVersion: 1, current: { lessonId: 'K4', step: 3, scores: [] } })).current.fp, undefined);
});
test('dayPick: по умолчанию null, parse чистит, dayPickFor возвращает сохранённое на ту же дату', async () => {
  const { dayPickFor, saveDayPick } = await import('../app/js/store/progress.js');
  assert.equal(emptyState().dayPick, null);
  assert.equal(parse(JSON.stringify({ schemaVersion: 1 })).dayPick, null);
  assert.equal(parse(JSON.stringify({ schemaVersion: 1, dayPick: { date: 'мусор', ids: ['a'] } })).dayPick, null);
  assert.deepEqual(parse(JSON.stringify({ schemaVersion: 1, dayPick: { date: '2026-12-13', ids: ['a', 5, 'b'] } })).dayPick, { date: '2026-12-13', ids: ['a', 'b'] });
  const ts = ['t01', 't02', 't03', 't04'].map((id) => ({ id, unlockAfter: null }));
  const s = saveDayPick(emptyState(), '2026-12-13', ['t04', 't03']);
  assert.deepEqual(dayPickFor(s, ts, '2026-12-13'), ['t04', 't03']);
  assert.equal(dayPickFor(s, ts, '2026-12-14').length, 3); // другая дата — считаем заново
});

test('вход звука: inputId и inputLabel переживают сохранение; мусор → null', () => {
  const s = emptyState();
  const card = { ...s, settings: { ...s.settings, inputId: 'abc123', inputLabel: 'USB Audio' } };
  const back = parse(serialize(card));
  assert.equal(back.settings.inputId, 'abc123');
  assert.equal(back.settings.inputLabel, 'USB Audio');
  for (const bad of [42, '', 'x'.repeat(201), { a: 1 }]) {
    const b = parse(serialize({ ...s, settings: { ...s.settings, inputId: bad, inputLabel: bad } }));
    assert.equal(b.settings.inputId, null);
    assert.equal(b.settings.inputLabel, null);
  }
  assert.equal(emptyState().settings.inputId, null);
});

test('knownNotes: открытые струны плюс ноты пройденных уроков', async () => {
  const { knownNotes } = await import('../app/js/store/progress.js');
  const lessons = { P1: { id: 'P1', teachesNotes: ['2-1'] }, P2: { id: 'P2', teachesNotes: ['2-3'] }, K1: { id: 'K1' } };
  const s0 = emptyState();
  assert.deepEqual([...knownNotes(s0, lessons)].sort(), ['1-0', '2-0', '3-0', '4-0', '5-0', '6-0']);
  const s1 = completeLesson(completeLesson(s0, 'P1', 1, '2026-12-13'), 'K1', 3, '2026-12-13');
  const k = knownNotes(s1, lessons);
  assert.equal(k.size, 7);
  assert.ok(k.has('2-1') && !k.has('2-3'));
});

test('навыки в прогрессе: старый файл цел, мусор отброшен, запись переживает сохранение', async () => {
  const P = await import('../app/js/store/progress.js');
  const old = P.parse(JSON.stringify({ schemaVersion: 1, done: { K1: { stars: 3 } } }));
  assert.equal(old.done.K1.stars, 3); assert.deepEqual(old.skills, {});
  const bad = P.parse(JSON.stringify({ schemaVersion: 1, skills: { x: 1, 'n:1-0': { ok: 'x', hint: 99, last: 5 }, 'n:2-1': null } }));
  assert.deepEqual(bad.skills, { 'n:1-0': { ok: 0, miss: 0, run: 0, hint: 3, last: '' } });
  assert.deepEqual(P.parse('{"schemaVersion":1,"skills":[1,2]}').skills, {});
  const s = P.practice(P.emptyState(), 'n:2-1', true, '2026-12-17');
  assert.deepEqual(P.parse(P.serialize(s)).skills, { 'n:2-1': { ok: 1, miss: 0, run: 1, hint: 0, last: '2026-12-17' } });
});
test('настройки папы «Ритм построже» и длительность занятия переживают перезапуск', async () => {
  const { parse: p, serialize: s, emptyState: e } = await import('../app/js/store/progress.js'); const st = e(); st.settings = { ...st.settings, rhythmStrict: true, sessionMin: 10 };
  const back = p(s(st)).settings; assert.equal(back.rhythmStrict, true); assert.equal(back.sessionMin, 10);
  assert.deepEqual([undefined, 7, 'x', 5].map((v) => p(JSON.stringify({ schemaVersion: 1, settings: { sessionMin: v } })).settings.sessionMin), [15, 15, 15, 5]);
});

test('пройденный урок открыт, даже если перед ним вставили новый', () => {
  const order = ['Z3', 'Z11', 'Z4'];
  const s = { ...emptyState(), done: { Z3: 3, Z4: 2 } };
  assert.equal(isUnlocked(s, 'Z4', order), true);
  assert.equal(isUnlocked(s, 'Z11', order), true);
  assert.equal(isUnlocked({ ...emptyState(), done: { Z3: 3 } }, 'Z4', order), false);
});
