// Сцена песни: раскладка грифа, дорожки и Аккордия (app/js/ui/scene/layout.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneLayout, CAT_ASPECT } from '../app/js/ui/scene/layout.js';

const cases = [];
for (const [w, h] of [[1280, 620], [1280, 548], [1024, 430], [1024, 352]])
  for (const grow of [0, 0.5, 1]) for (const frets of [5, 12]) for (const neck of [true, false])
    cases.push({ name: `${w}×${h} рост ${grow} лады ${frets}${neck ? '' : ' без грифа'}`, w, h, grow, frets, neck });

for (const c of cases) test(`раскладка ${c.name}`, () => {
  const L = sceneLayout(c);
  if (L.neck) {
    assert.ok(L.neck.y >= 0 && L.neck.y + L.neck.h <= L.lane.y, 'гриф над дорожкой');
    assert.ok(L.cat.x >= L.neck.x + L.neck.w, 'Аккордий правее грифа');
  } else assert.ok(L.lane.h >= c.h * 0.6, 'без грифа дорожка выше');
  assert.ok(L.lane.h >= 170 && L.lane.y + L.lane.h <= c.h + 0.01, 'дорожка ≥ 170 и внутри сцены');
  assert.ok(L.top - L.r >= 14, 'над первой струной есть место номеру такта');
  assert.ok(L.top + 5 * L.rowGap + L.r <= L.lane.h - 18 + 0.01, 'под шестой струной есть место слогу');
  assert.ok(L.r >= 12, `нота не мельче 24 px (${L.r})`);
  assert.ok(L.cat.x + L.cat.h * CAT_ASPECT <= c.w + 1 && L.cat.y >= 0 && L.cat.y + L.cat.h <= L.lane.y + 6, 'Аккордий на сцене');
});

test('1280×620, песня: нота ≥ 56 px, гриф около трети; разучивание: около 55 %', () => {
  const a = sceneLayout({ w: 1280, h: 620, grow: 0, neck: true, frets: 5 }), b = sceneLayout({ w: 1280, h: 620, grow: 1, neck: true, frets: 5 });
  assert.ok(a.r * 2 >= 56, String(a.r * 2));
  assert.ok(a.neck.h / 620 > 0.3 && a.neck.h / 620 < 0.36);
  assert.ok(b.neck.h / 620 > 0.52 && b.neck.h / 620 < 0.57);
  assert.ok(b.neck.w > a.neck.w * 1.3);
});
test('частые ноты раздвигаются: соседние кружки на одной струне не слипаются, но дорожка не растянута больше чем в 1,7 раза', () => {
  const base = sceneLayout({ w: 1280, h: 620, grow: 0, neck: true, frets: 5 });
  const fast = sceneLayout({ w: 1280, h: 620, grow: 0, neck: true, frets: 5, minGap: 0.25 });
  assert.ok(fast.ppb * 0.25 >= fast.r * 2, `${fast.ppb * 0.25} < ${fast.r * 2}`);
  assert.ok(fast.ppb <= base.ppb * 1.7 + 0.01);
});
test('буквы пальцев в сцене: есть при обычном грифе и без грифа, нет при большом', () => {
  const at = (grow, neck) => sceneLayout({ w: 1280, h: 620, grow, neck, frets: 5 }).legend;
  assert.deepEqual([at(0, true), at(1, true), at(0, false), at(1, false)], [true, false, true, true]);
});
