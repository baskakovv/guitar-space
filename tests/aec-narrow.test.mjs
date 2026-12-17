// Task 7b: узкополосная опора, ребёнка нет (как aec-echo.test.mjs: правило обучения mic.js, все онсеты сценария).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const show = (t, kind, r) => t.diagnostic(`${kind}: лишних онсетов ${r.other} на ${r.seedsWithFalse}/${r.per.length} seed (${((60 * r.other) / r.secs).toFixed(2)} в минуту); ${r.per.filter((x) => x.includes('[')).join(' ') || 'нигде'}`);

// Опора — только чистые тоны или щелчки (колокольчик на одной ноте, мелодия колокольчиком, метроном), ребёнка нет.
// С «вжухом» (так в приложении: tuneEars перед первым шагом с микрофоном) фильтр знает всю полосу — измерено 0 на 40 у колокольчика
// и метронома, 3 на 40 у мелодии.
test('narrowband reference after «вжух», no child (40 seeds): ≤ 1 false onset per 8 seeds for each kind', async (t) => {
  for (const kind of ['bells', 'clickTrack', 'bellMelody']) {
    const r = await scoreSeeds(kind, SEEDS, { opts: { whoosh: 0.3 } });
    show(t, `${kind} + вжух`, r);
    assert.ok(r.other <= SEEDS.length / 8, `${kind}: ${r.other}`);
  }
});
