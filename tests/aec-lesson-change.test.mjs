// Task 7b, раунд 2 (ревью Fable): урок целиком, шум и смена пути посреди шага. Сценарий и правило обучения —
// runLessonScenario в fixtures/aec-signals.mjs; 12 seed; пороги с запасом к измеренному (отчёт, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreLessons } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 12 }, (_, i) => 301 + i);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, name, r) => t.diagnostic(`${name}: услышано ${r.hits}/${r.notes}${r.notes ? ` (${pct(r).toFixed(0)} %)` : ''}, лишних ${r.extra} (с высотой ${r.pitchedExtra}), сошёлся к шагу ${r.conv}/${SEEDS.length}; ${r.per.join(' ')}`);

// Шум комнаты −45 dBFS (вентилятор, улица). Фильтр сходится не всегда (9/12) — тогда запасной путь. Измерено:
// 181/240 (75 %; раньше 72 %), без ребёнка 15 лишних на 12 прогонов.
test('noise −45 dBFS (12 seeds): ≥ 65 % heard; no child ≤ 3 false onsets per run', async (t) => {
  const a = await scoreLessons(SEEDS, { noiseDb: -45 });
  show(t, 'шум −45', a);
  assert.ok(pct(a) >= 65, `${pct(a).toFixed(0)} %`);
  const b = await scoreLessons(SEEDS, { noiseDb: -45, child: false });
  show(t, 'шум −45, без ребёнка', b);
  assert.ok(b.extra <= 3 * SEEDS.length, `лишних ${b.extra}`);
});

// Задержка вывода выросла на 40 мс посреди шага (фильтр заморожен): «сломан» → гейт осторожен → через 1,5 с запасной
// сырой путь до конца шага (между шагами фильтр доучится: не сошёлся — учится). Измерено: 46 % (раньше 5 %), но сырой
// путь слышит и приложение: без ребёнка 125 лишних на 12 прогонов (в шагах их ещё режут фильтры песни) — известный предел.
test('delay +40 ms mid-step (12 seeds): ≥ 35 % heard; no child ≤ 15 false onsets per run', async (t) => {
  const a = await scoreLessons(SEEDS, { pert: { delayMs: 40 } });
  show(t, 'задержка +40 мс', a);
  assert.ok(pct(a) >= 35, `${pct(a).toFixed(0)} %`);
  const b = await scoreLessons(SEEDS, { pert: { delayMs: 40 }, child: false });
  show(t, 'задержка +40 мс, без ребёнка', b);
  assert.ok(b.extra <= 15 * SEEDS.length, `лишних ${b.extra}`);
});
