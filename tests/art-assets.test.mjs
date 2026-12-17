// Рисунки этапа «Обучение» на месте, лёгкие, и все пути из данных ведут к файлам.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { HEROES, heroSrc } from '../app/js/core/heroes.js';
import { ROOMS } from '../app/js/ui/rooms.js';

const json = (p) => JSON.parse(readFileSync(p, 'utf8')), missing = (list) => list.filter((p) => !existsSync(`app/${p}`));
test('у каждого героя есть все позы', () => assert.deepEqual(missing(Object.entries(HEROES).flatMap(([w, h]) => h.poses.map((p) => heroSrc(w, p)))), []));
test('у каждой комнаты, кроме мостика, свой фон', () => assert.deepEqual(missing(ROOMS.filter((r) => r !== 'bridge').map((r) => `assets/rooms/${r}.webp`)), []));
test('у каждой вещи каюты есть рисунок', () => assert.deepEqual(missing(json('app/content/ship.json').decor.map((d) => `assets/items/${d.id}.webp`)), []));
test('фоны планет и кепки-награды на месте', () => { const ps = json('app/content/planets.json').planets; assert.deepEqual(missing(ps.map((p) => p.bg)), []); assert.deepEqual(missing(ps.map((p) => `assets/caps/${p.reward.id}.webp`)), []); });
test('новые рисунки вместе не тяжелее 6 МБ, один — не тяжелее 400 КБ', () => {
  const files = ['heroes', 'rooms', 'items', 'story'].filter((d) => existsSync(`app/assets/${d}`)).flatMap((d) => readdirSync(`app/assets/${d}`).map((f) => `app/assets/${d}/${f}`)).concat(['ritmus', 'notia', 'pesennaya', 'kristallia'].map((n) => `app/assets/bg/${n}.webp`)), size = files.map((f) => statSync(f).size);
  assert.ok(size.reduce((a, b) => a + b, 0) < 6 * 1024 * 1024); assert.deepEqual(files.filter((f, i) => size[i] > 400 * 1024), []);
});
