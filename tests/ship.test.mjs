// Корабль: что починено, что открыто, что нового (app/js/core/ship.js). Всё считается из пройденных уроков.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planetColor, shipParts, decorOpen, capsOf, news, wearCap, toggleDecor, careDone, careToday, CARES } from '../app/js/core/ship.js';
import { emptyState, completeLesson, parse, serialize } from '../app/js/store/progress.js';

const SHIP = JSON.parse(readFileSync('app/content/ship.json', 'utf8')), ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const PLANETS = { planets: [{ id: 'kosmodrom', lessons: ids('K', 6), reward: { id: 'cap-red', label: 'Красная кепка' } }, { id: 'ritmus', lessons: ids('R', 9), musician: 'drums', reward: { id: 'cap-drum', label: 'Кепка барабанщика' } }, { id: 'notia', lessons: ids('N', 10), musician: 'violin' }] };
const C = { planets: PLANETS, ship: SHIP }, D = '2026-12-17';
const after = (...list) => list.flat().reduce((s, id) => completeLesson(s, id, 3, D), emptyState());

test('планета возвращает цвет с каждым уроком', () => {
  const r = PLANETS.planets[1]; assert.equal(planetColor(emptyState(), r), 0); assert.ok(Math.abs(planetColor(after('R1', 'R2', 'R3'), r) - 1 / 3) < 1e-9); assert.equal(planetColor(after(ids('R', 9)), r), 1); assert.equal(planetColor(emptyState(), PLANETS.planets[0]), 1, 'планеты без музыканта цвета не теряли');
});
test('ремонт: старые уроки корабль не чинили, последний новый урок чинит последнюю деталь', () => {
  assert.equal(shipParts(after(ids('K', 6)), PLANETS, SHIP.parts).done, 0); const a = shipParts(after('R1', 'R2'), PLANETS, SHIP.parts); assert.deepEqual([a.done, a.total, a.next.id], [1, 12, 'wheel']); assert.equal(a.parts[0].ok, true);
  const all = shipParts(after(ids('R', 9), ids('N', 10)), PLANETS, SHIP.parts); assert.deepEqual([all.done, all.next], [12, null]); let last = 0; const s = []; for (const id of [...ids('R', 9), ...ids('N', 10)]) { s.push(id); const d = shipParts(after(s), PLANETS, SHIP.parts).done; assert.ok(d >= last && d - last <= 1, 'не больше детали за урок'); last = d; }
  assert.deepEqual(shipParts(emptyState(), { planets: [] }, SHIP.parts).done, 0);
});
test('вещи каюты открываются по числу уроков; надеть и поставить можно только своё', () => {
  assert.deepEqual([...decorOpen(after('K1', 'K2'), SHIP.decor)], []); assert.deepEqual([...decorOpen(after(ids('K', 6)), SHIP.decor)], ['wall-poster', 'rug-vinyl']);
  let s = after(ids('K', 6)); s = toggleDecor(s, SHIP.decor, 'rug-vinyl'); assert.deepEqual(s.look.decor, { floor: 'rug-vinyl' }); assert.equal(toggleDecor(s, SHIP.decor, 'rug-keys'), s, 'ещё не открыто'); assert.deepEqual(toggleDecor(s, SHIP.decor, 'rug-vinyl').look.decor, {}, 'второе касание убирает');
  assert.equal(wearCap(s, 'cap-red'), s); s = { ...s, rewards: ['cap-red'] }; assert.equal(wearCap(s, 'cap-red').look.cap, 'cap-red'); assert.equal(wearCap(wearCap(s, 'cap-red'), null).look.cap, null);
});
test('вещи стоят по порядку, в каждом из четырёх мест по три', () => { assert.deepEqual(SHIP.decor.map((d) => d.need), [...SHIP.decor.map((d) => d.need)].sort((a, b) => a - b)); for (const slot of ['wall', 'floor', 'lamp', 'pal']) assert.equal(SHIP.decor.filter((d) => d.slot === slot).length, 3); assert.equal(SHIP.parts.length, 12); });
test('кепки: награды планет и тренировок, полученные отмечены', () => {
  const c = capsOf({ ...emptyState(), rewards: ['cap-red'] }, PLANETS); assert.equal(c.find((x) => x.id === 'cap-red').got, true); assert.equal(c.find((x) => x.id === 'cap-drum').got, false); assert.ok(c.some((x) => x.id === 'cap-rainbow')); assert.equal(new Set(c.map((x) => x.id)).size, c.length);
});
test('после урока одна новость, важнее всего — музыкант; повтор новостей не даёт', () => {
  const s = after(ids('R', 8)), done = completeLesson(s, 'R9', 3, D); assert.deepEqual(news(s, done, C), { kind: 'musician', who: 'drums', planet: 'ritmus' });
  assert.equal(news(after('R1'), after('R1', 'R2'), C).kind, 'part'); const d = news(after('K1', 'K2'), after('K1', 'K2', 'K3'), C); assert.deepEqual([d.kind, d.item.id], ['decor', 'wall-poster']); assert.equal(news(done, completeLesson(done, 'R9', 3, D), C), null); assert.equal(news(after('K1'), after('K1', 'K2'), C), null);
});
test('уход: каждое дело раз в день, завтра снова', () => {
  let s = careDone(emptyState(), 'feed', D); s = careDone(s, 'feed', D); assert.deepEqual([...careToday(s, D)], ['feed']); s = careDone(s, 'wash', D); assert.equal(careToday(s, D).size, 2); assert.equal(careToday(s, '2026-12-18').size, 0); assert.deepEqual([...careToday(careDone(s, 'sleep', '2026-12-18'), '2026-12-18')], ['sleep']); assert.equal(careDone(s, 'fly', D), s); assert.equal(CARES.length, 3);
});
test('старый файл прогресса открывается, чужое в облике отбрасывается, своё переживает перенос', () => {
  const old = JSON.parse(serialize(emptyState())); delete old.look; delete old.care; const s = parse(JSON.stringify(old)); assert.deepEqual(s.look, { cap: null, decor: {} }); assert.deepEqual(s.care, { day: '', done: [] });
  const bad = parse(JSON.stringify({ ...old, look: { cap: 7, decor: { wall: 'x', __proto__: 1, floor: 5 } }, care: { day: 'вчера', done: 'всё' } })); assert.deepEqual(bad.look, { cap: null, decor: { wall: 'x' } }); assert.deepEqual(bad.care, { day: '', done: [] });
  const mine = { ...emptyState(), rewards: ['cap-red'], look: { cap: 'cap-red', decor: { floor: 'rug-vinyl' } }, care: { day: D, done: ['feed'] } }; const back = parse(serialize(mine)); assert.deepEqual([back.look, back.care], [mine.look, mine.care]); assert.equal(parse(serialize({ ...mine, rewards: [] })).look.cap, null, 'кепки больше нет в наградах');
});
