// Task 7b, раунд 2 (ревью Fable): урок целиком, запасной путь (C2). Сценарий и правило обучения — runLessonScenario
// в fixtures/aec-signals.mjs; 12 seed; пороги с запасом к измеренному (отчёт, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreLessons } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 12 }, (_, i) => 301 + i);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, name, r) => t.diagnostic(`${name}: услышано ${r.hits}/${r.notes}${r.notes ? ` (${pct(r).toFixed(0)} %)` : ''}, лишних ${r.extra} (с высотой ${r.pitchedExtra}), сошёлся к шагу ${r.conv}/${SEEDS.length}; ${r.per.join(' ')}`);

// C2: эха нет (наушники при выключенном переключателе) — фильтр не сходится никогда; раньше осторожный гейт глушил
// всё (1 % нот). Запасной путь через 1,5 с: сырой микрофон без гейта. Измерено: 239/240, 1 лишний.
test('C2: no echo at all (headphones with the switch off, 12 seeds): ≥ 95 % heard, ≤ 1 extra per 20 notes', async (t) => {
  const r = await scoreLessons(SEEDS, { echoGain: 0, childRms: 0.05 });
  show(t, 'нет эха', r);
  assert.ok(pct(r) >= 95, `${pct(r).toFixed(0)} %`);
  assert.ok(r.extra <= r.notes / 20, `лишних ${r.extra}`);
});

// C2: холодный фильтр, только «вжух» (голос не через мастер) — не сходится; запасной путь — пол, а не лечение: сырой
// микрофон слышит и приложение (лишние — в основном без высоты или у нот приложения). Раньше — 0 %, потом 49 %. Измерено: 99 %.
test('C2: cold filter, «вжух» only (12 seeds): the raw fallback hears ≥ 92 % instead of nothing', async (t) => {
  const r = await scoreLessons(SEEDS, { pre: 'whoosh' });
  show(t, 'холодный, только вжух', r);
  assert.ok(pct(r) >= 92, `${pct(r).toFixed(0)} %`);
});
