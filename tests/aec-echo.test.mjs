// Task 7b: ребёнка нет — микрофон не должен «слышать» ничего. Ядро AEC с постфильтром + mic.js, фильтр учится по
// правилу mic.js (окно настройки 3,5 с, дальше — только пока не сошёлся); считаются все онсеты за весь сценарий.
// Новое ухо (core/ear.js) слышит ребёнка вдвое лучше, а остатки речи из динамика иногда принимает за ноту (прежний общий
// гейт — почти никогда): около одной лишней на 18 с речи, хотя шаг всё это время ждёт ми (худший случай). В приложении этого
// не видно: пока говорит Аккордий, шаги щипки не засчитывают (voiceTalking).
// Пороги — доли на 40 (узкая полоса — 20) seed, с запасом к измеренному (числа — в диагностике и отчёте, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const show = (t, kind, r) => t.diagnostic(`${kind}: лишних онсетов ${r.other} на ${r.seedsWithFalse}/${r.per.length} seed (${((60 * r.other) / r.secs).toFixed(2)} в минуту); ${r.per.filter((x) => x.includes('[')).join(' ') || 'нигде'}`);

// 10 с: голос Аккордия, оркестр (вне регистра ребёнка), щипки ми/соль на октаву выше. Измерено: 22 на 14/40.
test('echo only, 10 s (40 seeds): clean on ≥ 50 % of seeds, ≤ 1 false onset per 13 s', async (t) => {
  const r = await scoreSeeds('echoOnly', SEEDS);
  show(t, 'echoOnly', r);
  assert.ok(SEEDS.length - r.seedsWithFalse >= 0.5 * SEEDS.length, `чисто только на ${SEEDS.length - r.seedsWithFalse} seed`);
  assert.ok(r.other <= 0.75 * SEEDS.length, `всего лишних ${r.other}`);
});

// 8 с речи и оркестра. С «вжухом» (так в приложении: tuneEars перед первым шагом с микрофоном) — измерено 12 на 9/40.
// Без него (синтез «вжуха» не удался: окно настройки — одна реплика) — 15 на 10/40: фильтр, замороженный после 3,5 с
// одной речи, хуже гасит новые ноты оркестра.
test('speech + orchestra, no child, 8 s (40 seeds): with «вжух» ≤ 1 per 2 seeds; without it ≤ 2 per seed', async (t) => {
  const a = await scoreSeeds('erle', SEEDS);
  show(t, 'erle + вжух', a);
  assert.ok(a.other <= SEEDS.length / 2, `лишних ${a.other}`);
  const b = await scoreSeeds('erle', SEEDS, { opts: {} });
  show(t, 'erle без вжуха', b);
  assert.ok(b.other <= 2 * SEEDS.length, `лишних ${b.other}`);
});
