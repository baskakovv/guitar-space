// Task 7b: узкополосная опора без «вжуха» (его синтез не удался), ребёнка нет (как aec-echo.test.mjs: правило обучения mic.js, все онсеты сценария).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const show = (t, kind, r) => t.diagnostic(`${kind}: лишних онсетов ${r.other} на ${r.seedsWithFalse}/${r.per.length} seed (${((60 * r.other) / r.secs).toFixed(2)} в минуту); ${r.per.filter((x) => x.includes('[')).join(' ') || 'нигде'}`);

// Без «вжуха» окно настройки — одна реплика; фильтр, выученный лишь на частотах колокольчиков и замороженный, новый
// тон в том же бине гасит плохо. Известный предел (поэтому tuneEars играет «вжух»); пороги — чтобы не стало хуже.
test('narrowband reference without «вжух», no child (40 seeds): bells and clicks clean on ≥ 90 % of seeds, bell melody ≤ 4 per seed', async (t) => {
  const r = {};
  for (const kind of ['bells', 'clickTrack', 'bellMelody']) { r[kind] = await scoreSeeds(kind, SEEDS, { opts: {} }); show(t, `${kind} без вжуха`, r[kind]); }
  for (const kind of ['bells', 'clickTrack']) assert.ok(r[kind].seedsWithFalse <= SEEDS.length / 10, `${kind}: на ${r[kind].seedsWithFalse} seed`);
  assert.ok(r.bellMelody.other <= 4 * SEEDS.length, `bellMelody: ${r.bellMelody.other}`);
});
