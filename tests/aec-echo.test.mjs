// Task 7b: ребёнка нет — микрофон не должен «слышать» ничего. Ядро AEC с постфильтром + mic.js, фильтр учится по
// правилу mic.js (окно настройки 3,5 с, дальше — только пока не сошёлся); считаются все онсеты за весь сценарий.
// Пороги — доли на 40 (узкая полоса — 20) seed, с запасом к измеренному (числа — в диагностике и отчёте, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const show = (t, kind, r) => t.diagnostic(`${kind}: лишних онсетов ${r.other} на ${r.seedsWithFalse}/${r.per.length} seed (${((60 * r.other) / r.secs).toFixed(2)} в минуту); ${r.per.filter((x) => x.includes('[')).join(' ') || 'нигде'}`);

// 10 с: голос Аккордия, оркестр (вне регистра ребёнка), щипки ми/соль на октаву выше. Измерено: 2 на 1/40.
test('echo only, 10 s (40 seeds): clean on ≥ 90 % of seeds, ≤ 1 false onset per 10 seeds', async (t) => {
  const r = await scoreSeeds('echoOnly', SEEDS);
  show(t, 'echoOnly', r);
  assert.ok(SEEDS.length - r.seedsWithFalse >= 0.9 * SEEDS.length, `чисто только на ${SEEDS.length - r.seedsWithFalse} seed`);
  assert.ok(r.other <= SEEDS.length / 10, `всего лишних ${r.other}`);
});

// 8 с речи и оркестра. С «вжухом» (так в приложении: tuneEars перед первым шагом с микрофоном) — измерено 0/40.
// Без него (синтез «вжуха» не удался: окно настройки — одна реплика) — 15 на 10/40: фильтр, замороженный после 3,5 с
// одной речи, хуже гасит новые ноты оркестра.
test('speech + orchestra, no child, 8 s (40 seeds): with «вжух» ≤ 1 per 20 seeds; without it ≤ 1 per 2 seeds', async (t) => {
  const a = await scoreSeeds('erle', SEEDS);
  show(t, 'erle + вжух', a);
  assert.ok(a.other <= SEEDS.length / 20, `лишних ${a.other}`);
  const b = await scoreSeeds('erle', SEEDS, { opts: {} });
  show(t, 'erle без вжуха', b);
  assert.ok(b.other <= SEEDS.length / 2, `лишних ${b.other}`);
});
