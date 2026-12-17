// Карта: маршрут планет, нажатая показывает уроки (app/js/ui/map.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, findAll, textOf, byLabel } from './fixtures/fake-dom.mjs';
import { emptyState, completeLesson } from '../app/js/store/progress.js';

const ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`), common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const PLANETS = { order: [...ids('K', 6), ...ids('Z', 10), ...ids('R', 9), ...ids('N', 10)], planets: [
  { id: 'kosmodrom', title: 'Космодром', bg: 'k.webp', lessons: ids('K', 6) }, { id: 'zima', title: 'Зимняя планета', bg: 'z.webp', lessons: ids('Z', 10) },
  { id: 'ritmus', title: 'Ритмус', bg: 'r.webp', lessons: ids('R', 9), musician: 'drums' }, { id: 'notia', title: 'Нотия', bg: 'n.webp', lessons: ids('N', 10), musician: 'violin' }] };
const after = (...l) => l.flat().reduce((s, id) => completeLesson(s, id, 3, '2026-12-16'), emptyState());

async function open(state, params = {}) {
  fakeDom(); const log = { go: [], said: [] }, app = { content: { common, planets: PLANETS }, progress: { get: () => state }, akkordiy: { pose() {}, say: async (l) => { log.said.push(l.id); } } };
  const { mapScreen } = await import('../app/js/ui/map.js'); const el = document.createElement('section'); mapScreen(el, params, app, { go: (...a) => log.go.push(a) });
  const stops = () => findAll(el, (e) => /(^| )stop( |$)/.test(e.className ?? '')), stars = () => findAll(el, (e) => /(^| )star( |$)/.test(e.className ?? ''));
  return { el, log, stops, stars, text: () => textOf(el), orb: (i) => findAll(stops()[i], (e) => /planet-orb/.test(e.className ?? ''))[0] };
}
test('все планеты на маршруте, открыта та, где Фёдор сейчас', async () => {
  const t = await open(after(ids('K', 6), ids('Z', 5))); assert.equal(t.stops().length, 4); assert.equal(t.stars().length, 10); assert.equal(t.stops().findIndex((s) => s.attrs['aria-pressed'] === 'true'), 1); assert.match(t.text(), /Зимняя планета/);
  const all = await open(after(PLANETS.order)); assert.equal(all.stops().findIndex((s) => s.attrs['aria-pressed'] === 'true'), 3);
});
test('нажатая планета показывает свои уроки, урок открывается', async () => {
  const t = await open(after(ids('K', 6))); t.stops()[0].click(); assert.equal(t.stars().length, 6); t.stars()[2].click(); assert.deepEqual(t.log.go, [['lesson', { lessonId: 'K3' }]]);
});
test('закрытая планета — «Долетим — узнаем», без названия и уроков', async () => {
  const t = await open(after(ids('K', 6))); assert.equal(/Ритмус|Нотия/.test(t.text()), false); t.stops()[2].click(); assert.equal(t.stars().length, 0); assert.match(t.text(), /Долетим — узнаем/); assert.equal(/Ритмус/.test(t.text()), false); assert.equal(t.stops()[2].attrs['aria-pressed'], 'true');
});
test('цвет возвращается с уроками; планеты без музыканта цветные всегда', async () => {
  const gray = (t, i) => Number(/grayscale\(([\d.]+)\)/.exec(t.orb(i).style.filter ?? '')?.[1] ?? 0);
  const a = await open(after(ids('K', 6), ids('Z', 10))); assert.equal(gray(a, 0), 0); assert.equal(gray(a, 1), 0); assert.equal(gray(a, 2), 1);
  const b = await open(after(ids('K', 6), ids('Z', 10), ids('R', 5))); assert.ok(gray(b, 2) > 0.3 && gray(b, 2) < 0.6); const c = await open(after(ids('K', 6), ids('Z', 10), ids('R', 9))); assert.equal(gray(c, 2), 0);
});
test('музыкант на планете — силуэт до спасения, на закрытой планете его нет', async () => {
  const hero = (t, i) => findAll(t.stops()[i], (e) => /stop-hero/.test(e.className ?? ''))[0]; const a = await open(after(ids('K', 6), ids('Z', 10), ids('R', 8))); assert.match(hero(a, 2).className, /lost/); assert.equal(hero(a, 3), undefined); assert.equal(hero(a, 0), undefined);
  const b = await open(after(ids('K', 6), ids('Z', 10), ids('R', 9))); assert.equal(/lost/.test(hero(b, 2).className), false);
});
test('пройденную планету можно назвать; закрытый урок не открывается, Аккордий объясняет', async () => {
  const t = await open(after(ids('K', 6)), { planetId: 'kosmodrom' }); byLabel(t.el, 'Назови планету').click(); assert.deepEqual(t.log.go, [['name-planet', { planetId: 'kosmodrom' }]]); t.stops()[1].click(); t.stars()[5].click(); assert.equal(t.log.go.length, 1); assert.deepEqual(t.log.said, [common.locked.id]);
});
