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
  assert.deepEqual(s.settings, { unlockAll: false, latencyMs: 0, voiceVolume: 0.5, musicVolume: 1, tempoFactor: 1, fingerLegend: true, explainTaps: true, orchestraSolo: false, headphones: false, aec: null });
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
