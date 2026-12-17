// Task 7b, раунд 2 (ревью Fable): урок целиком, шум и смена пути посреди шага. Сценарий и правило обучения —
// runLessonScenario в fixtures/aec-signals.mjs; 12 seed; пороги с запасом к измеренному (отчёт, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreLessons } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 12 }, (_, i) => 301 + i);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, name, r) => t.diagnostic(`${name}: услышано ${r.hits}/${r.notes}${r.notes ? ` (${pct(r).toFixed(0)} %)` : ''}, лишних ${r.extra} (с высотой ${r.pitchedExtra}), сошёлся к шагу ${r.conv}/${SEEDS.length}; ${r.per.join(' ')}`);

// Шум комнаты −45 dBFS (вентилятор, улица). Фильтр сходится не всегда (9/12) — тогда запасной путь. Измерено:
// 221/240 (92 %; прежде 75 %), без ребёнка 27 лишних на 12 прогонов.
test('noise −45 dBFS (12 seeds): ≥ 85 % heard; no child ≤ 3 false onsets per run', async (t) => {
  const a = await scoreLessons(SEEDS, { noiseDb: -45 });
  show(t, 'шум −45', a);
  assert.ok(pct(a) >= 85, `${pct(a).toFixed(0)} %`);
  const b = await scoreLessons(SEEDS, { noiseDb: -45, child: false });
  show(t, 'шум −45, без ребёнка', b);
  assert.ok(b.extra <= 3 * SEEDS.length, `лишних ${b.extra}`);
});

// Задержка вывода выросла на 40 мс посреди шага (фильтр заморожен): «сломан» → гейт осторожен → через 1,5 с запасной
// сырой путь до конца шага (между шагами фильтр доучится: не сошёлся — учится). Измерено: 86 % (прежде 46 %), но сырой
// путь слышит и приложение: без ребёнка 209 лишних на 12 прогонов, из них с высотой 47 (остальные — щелчки: песня их не
// засчитывает) — известный предел.
test('delay +40 ms mid-step (12 seeds): ≥ 78 % heard; no child ≤ 20 false onsets per run, with pitch ≤ 5', async (t) => {
  const a = await scoreLessons(SEEDS, { pert: { delayMs: 40 } });
  show(t, 'задержка +40 мс', a);
  assert.ok(pct(a) >= 78, `${pct(a).toFixed(0)} %`);
  const b = await scoreLessons(SEEDS, { pert: { delayMs: 40 }, child: false });
  show(t, 'задержка +40 мс, без ребёнка', b);
  assert.ok(b.extra <= 20 * SEEDS.length, `лишних ${b.extra}`);
  assert.ok(b.pitchedExtra <= 5 * SEEDS.length, `с высотой ${b.pitchedExtra}`);
});
