// Task 7b, раунд 2 (ревью Fable): урок целиком, смена громкости посреди шага (I1). Сценарий и правило обучения — runLessonScenario
// в fixtures/aec-signals.mjs; 12 seed; пороги с запасом к измеренному (отчёт, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreLessons } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 12 }, (_, i) => 301 + i);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, name, r) => t.diagnostic(`${name}: услышано ${r.hits}/${r.notes}${r.notes ? ` (${pct(r).toFixed(0)} %)` : ''}, лишних ${r.extra} (с высотой ${r.pitchedExtra}), сошёлся к шагу ${r.conv}/${SEEDS.length}; ${r.per.join(' ')}`);

// I1: громкость прибавили посреди шага (фильтр заморожен). Раньше гейт верил старой ERLE: +6 дБ — 14 ложных на 12
// прогонов без ребёнка, +12 дБ — 119. Теперь устойчивое «сломан» и замороженного фильтра делает гейт осторожным.
// Измерено: 0 и 23.
test('I1: volume up mid-step, no child (12 seeds): +6 dB ≤ 2 false onsets, +12 dB ≤ 40', async (t) => {
  const a = await scoreLessons(SEEDS, { pert: { gainDb: 6 }, child: false });
  show(t, 'громкость +6 дБ', a);
  assert.ok(a.extra <= 2, `+6 дБ: ${a.extra}`);
  const b = await scoreLessons(SEEDS, { pert: { gainDb: 12 }, child: false });
  show(t, 'громкость +12 дБ', b);
  assert.ok(b.extra <= 40, `+12 дБ: ${b.extra}`);
});
