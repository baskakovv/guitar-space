// Комнаты корабля: мостик, двигатель, репетиция, концертный зал, каюта (app/js/ui/rooms.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, findAll, textOf, byLabel, buttons } from './fixtures/fake-dom.mjs';
import { emptyState, completeLesson, addFuel } from '../app/js/store/progress.js';

const json = (p) => JSON.parse(readFileSync(p, 'utf8')), D = '2026-12-17', ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const PLANETS = { order: [...ids('K', 6), ...ids('R', 9)], planets: [{ id: 'kosmodrom', title: 'Космодром', bg: 'x', lessons: ids('K', 6), reward: { id: 'cap-red', label: 'Красная кепка' } }, { id: 'ritmus', title: 'Ритмус', bg: 'y', lessons: ids('R', 9), musician: 'drums' }] };
const after = (...l) => l.flat().reduce((s, id) => completeLesson(s, id, 3, '2026-12-16'), emptyState());
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function open(room, state = emptyState(), { band = null } = {}) {
  fakeDom(); globalThis.Image = class { set src(v) {} }; let st = state; const log = { go: [], said: [], worn: [], poses: [] };
  const app = { today: () => D, mic: { state: 'ok' }, content: { common: json('app/content/common.json'), planets: PLANETS, ship: json('app/content/ship.json') }, progress: { get: () => st, update: (f) => { st = f(st); } },
    audio: { ctx: { currentTime: 0 }, band, synth: { cancel() {}, chime() {} } }, akkordiy: { pose: (p) => log.poses.push(p), say: async (l) => { log.said.push(l.id); }, wear: (c) => log.worn.push(c), clear() {} } };
  const { roomScreen, ROOMS } = await import('../app/js/ui/rooms.js'); const el = document.createElement('section'); const off = roomScreen(el, { room }, app, { go: (...a) => log.go.push(a), startDay: () => log.go.push(['day']) });
  return { el, app, log, ROOMS, off, text: () => textOf(el), tap: (l) => { const b = byLabel(el, l); assert.ok(b, `нет кнопки «${l}»`); b.click(); }, st: () => st };
}
test('внизу пять комнат, нынешняя отмечена, нажатие ведёт в комнату', async () => {
  const t = await open('bridge'); assert.deepEqual(t.ROOMS, ['bridge', 'engine', 'practice', 'stage', 'cabin']); const nav = findAll(t.el, (e) => e.className === 'rooms-nav')[0]; assert.equal(buttons(nav).length, 5); assert.equal(buttons(nav).filter((b) => b.attrs['aria-current'] === 'page').length, 1);
  buttons(nav)[4].click(); assert.deepEqual(t.log.go, [['home', { room: 'cabin' }]]); buttons(nav)[0].click(); assert.equal(t.log.go.length, 1, 'в этой же комнате остаёмся');
});
test('мостик: полёт дня, карта, тюнер, грамота, папа; начатый урок — «Продолжить полёт»', async () => {
  const t = await open('bridge', after('K1')); t.tap('Полёт дня'); t.tap('Карта'); t.tap('Тюнер'); t.tap('Грамота'); t.tap('Папа'); assert.deepEqual(t.log.go.map((x) => x[0]), ['lesson', 'map', 'tuner', 'gramota', 'dad']); assert.equal(t.log.go[0][1].lessonId, 'K2');
  const c = await open('bridge', { ...after('K1'), current: { lessonId: 'K2', step: 3, scores: [] } }); c.tap('Продолжить полёт'); assert.deepEqual(c.log.go[0], ['lesson', { lessonId: 'K2', step: 3 }]);
  const all = await open('bridge', after(PLANETS.order)); all.tap('Полёт дня'); assert.equal(all.log.go.length, 0); assert.equal(all.log.said.length, 1);
});
test('двигатель: сколько топлива, заправка ведёт к следующему уроку, ремонт показан', async () => {
  const s = addFuel(after(ids('K', 6), 'R1', 'R2'), 75), t = await open('engine', s); assert.match(t.text(), /50 %/); assert.match(t.text(), /2 из 12/); assert.match(t.text(), /Барабан двигателя|Носовые огни/); t.tap('Заправить'); assert.deepEqual(t.log.go, [['fuel', { then: 'R3' }]]);
  const full = await open('engine', addFuel(s, 500)); assert.equal(byLabel(full.el, 'Заправить'), undefined); full.tap('Летим'); assert.deepEqual(full.log.go, [['lesson', { lessonId: 'R3' }]]);
});
test('репетиция: ритм, дуэль, папа, тренировки, тренировка дня', async () => {
  const t = await open('practice'); t.tap('Ритм'); t.tap('Дуэль'); t.tap('Тренировки'); t.tap('Тренировка дня'); t.tap('Папин ритм'); assert.deepEqual(t.log.go, [['rhythm', { tab: 'kid' }], ['rhythm', { tab: 'duel' }], ['trainings'], ['day'], ['rhythm', { tab: 'dad' }]]);
});
test('зал: спасённый музыкант играет свою фразу, потерянный — силуэт без имени', async () => {
  const played = [], band = { load: async (i) => new Set(i), has: () => true, play: (x) => { played.push(x); return true; } };
  const t = await open('stage', after(ids('K', 6), ids('R', 9)), { band }); assert.match(t.text(), /Тактик/); assert.equal(/Смычок/.test(t.text()), false); const m = findAll(t.el, (e) => e.className?.startsWith?.('mus ') || e.className === 'mus'); assert.equal(m.length, 4);
  m[0].click(); await tick(); assert.ok(played.length >= 4); m[1].click(); await tick(); assert.deepEqual(t.log.said.slice(-1), ['C-ship-lost']); t.tap('Песни'); t.tap('Альбом'); assert.deepEqual(t.log.go.map((x) => x[0]), ['songs', 'album']);
});
test('каюта: заработанная кепка надевается сразу и снимается, чужая — нет', async () => {
  const t = await open('cabin', { ...after(ids('K', 6)), rewards: ['cap-red'] }); t.tap('Красная кепка'); assert.deepEqual([t.st().look.cap, t.log.worn.at(-1)], ['cap-red', 'cap-red']); t.tap('Красная кепка'); assert.deepEqual([t.st().look.cap, t.log.worn.at(-1)], [null, null]); t.tap('Радужная кепка'); assert.equal(t.st().look.cap, null);
});
test('каюта: вещь ставится на место и убирается; закрытая говорит, сколько уроков осталось', async () => {
  const t = await open('cabin', after(ids('K', 6))); t.tap('Вещи'); t.tap('Ковёр-пластинка'); assert.equal(t.st().look.decor.floor, 'rug-vinyl'); assert.ok(findAll(t.el, (e) => /decor-floor/.test(e.className ?? ''))[0]); t.tap('Ковёр-пластинка'); assert.equal(t.st().look.decor.floor, undefined); assert.match(t.text(), /ещё 3 урока/); t.tap('Лампа-планета'); assert.equal(t.st().look.decor.lamp, undefined);
});
test('каюта: «Играй нотами» и уход открывают игру; сделанное сегодня отмечено', async () => {
  const t = await open('cabin', { ...emptyState(), care: { day: D, done: ['feed'] } }); t.tap('Играй нотами'); t.tap('Умыться'); assert.deepEqual(t.log.go, [['cabin', { mode: 'play' }], ['cabin', { mode: 'wash' }]]); assert.equal(textOf(byLabel(t.el, 'Рыбка')).includes('✓'), true); assert.equal(textOf(byLabel(t.el, 'Умыться')).includes('✓'), false);
});
test('в комнате Аккордий говорит один раз за запуск; неизвестная комната — мостик', async () => {
  const a = await open('engine'); const b = await open('engine'); assert.equal(a.log.said.length + b.log.said.length <= 1, true); const t = await open('подвал'); assert.ok(byLabel(t.el, 'Карта'));
});
