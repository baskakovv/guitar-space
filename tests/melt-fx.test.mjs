import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverMap, imageToScreen, treeLightPoints, TREE_BOX, ICE_BOX, IMG_W, IMG_H } from '../app/js/steps/melt-fx.js';

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test('coverMap: background-size cover, position center (1600×900 в 1024×600)', () => {
  const m = coverMap(IMG_W, IMG_H, 1024, 600);
  near(m.scale, 600 / 900);                                   // ограничивает высота
  near(m.offX, (1024 - 1600 * (600 / 900)) / 2);
  near(m.offY, 0);
  const w = coverMap(IMG_W, IMG_H, 1280, 800);
  near(w.scale, 800 / 900); near(w.offX, (1280 - 1600 * (800 / 900)) / 2);
});
test('coverMap: узкий экран — ограничивает ширина, картинка сдвинута по вертикали', () => {
  const m = coverMap(IMG_W, IMG_H, 800, 1280);
  near(m.scale, 1280 / 900);
  near(m.offY, 0); assert.ok(m.offX < 0);
  const t = coverMap(IMG_W, IMG_H, 1600, 800);                // ограничивает ширина: сдвиг по вертикали
  near(t.scale, 1); near(t.offY, (800 - 900) / 2);
});
test('imageToScreen: центр картинки — центр экрана; углы по карте', () => {
  for (const [w, h] of [[1024, 600], [1280, 800], [1600, 1000], [800, 1280]]) {
    const m = coverMap(IMG_W, IMG_H, w, h);
    const c = imageToScreen({ x: IMG_W / 2, y: IMG_H / 2 }, m);
    near(c.x, w / 2); near(c.y, h / 2);
  }
  const m = coverMap(IMG_W, IMG_H, 1280, 800);
  const p = imageToScreen({ x: 900, y: 300 }, m);
  near(p.x, m.offX + 900 * m.scale); near(p.y, m.offY + 300 * m.scale);
});
test('огоньки гирлянды лежат внутри ёлки на картинке (x 740–1060, y 40–510)', () => {
  assert.deepEqual([TREE_BOX.x0, TREE_BOX.x1, TREE_BOX.y0, TREE_BOX.y1], [740, 1060, 40, 510]);
  assert.deepEqual([ICE_BOX.x0, ICE_BOX.x1, ICE_BOX.y0, ICE_BOX.y1], [640, 1110, 10, 520]);
  const pts = treeLightPoints();
  assert.ok(pts.length >= 10);
  for (const p of pts) {
    assert.ok(p.x >= TREE_BOX.x0 && p.x <= TREE_BOX.x1 && p.y >= TREE_BOX.y0 && p.y <= TREE_BOX.y1, JSON.stringify(p));
    const half = ((TREE_BOX.x1 - TREE_BOX.x0) / 2) * ((p.y - TREE_BOX.y0) / (TREE_BOX.y1 - TREE_BOX.y0));
    assert.ok(Math.abs(p.x - 900) <= half + 1, `внутри силуэта ${JSON.stringify(p)}`);
  }
});
