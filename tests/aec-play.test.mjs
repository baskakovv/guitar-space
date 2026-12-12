// Task 7b: ребёнок играет вместе с приложением. Ядро AEC с постфильтром + настоящий mic.js + playlog, 40 seed,
// проверки — по долям (пороги с запасом к измеренному: числа в диагностике и в отчёте, раунд 2). Фильтр учится по
// правилу mic.js (learnRule: окно настройки, дальше — только пока не сошёлся); шаг слушает с 4 с (песня) или 3,5 с
// (унисон): фильтр заморожен, mic.listening(true) — с запасным путём. Лишние онсеты: echo — не рядом с нотой ребёнка
// (эхо, речь; гейт обязан отсечь), kid — у ноты ребёнка, но не та высота или без высоты (предел YIN в двух звенящих
// нотах, не эхо; шаг песни онсеты без высоты не засчитывает).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, kind, r) => t.diagnostic(`${kind}: услышано ${r.hits}/${r.notes} (${pct(r).toFixed(0)} %), лишних в окне слушания ${r.other} (эхо ${r.echoFalse}, у ноты ребёнка ${r.childErr}) на ${r.seedsWithFalse}/${r.per.length} seed; ${r.per.filter((x) => x.includes('[') || !/:(\d+)\/\1\b/.test(x)).join(' ')}`);

// Песня: ребёнок на каждую долю (ми/си/соль, ±40 мс, −6 ± 3 дБ к эху), приложение ведёт мелодию колокольчиком на
// октаву выше, бас через долю, щелчки; до песни — речь, «вжух», разминка оркестра. Измерено: 86 %, 0,5 лишних на 10 нот.
test('play-along song, child at −6 dB (40 seeds): ≥ 83 % heard, ≤ 1 extra onset per 10 notes, echo-caused ≤ 1 per 100', async (t) => {
  const r = await scoreSeeds('song', SEEDS, { onlyListen: true });
  show(t, 'song', r);
  assert.ok(pct(r) >= 83, `услышано ${pct(r).toFixed(0)} %`);
  assert.ok(r.other <= r.notes / 10, `лишних ${r.other} на ${r.notes} нот`);
  assert.ok(r.echoFalse <= r.notes / 100, `от эха ${r.echoFalse}`);
});

// Унисон: колокольчик приложения E5 + ребёнок E4; затем отдельно E5 и щипок приложения E4 — единственный звук
// приложения в регистре ребёнка (правило playlog). Измерено: 39/40, 1 лишний.
test('unison: app bell E5 + child E4 (40 seeds): ≥ 90 % heard, ≤ 1 extra per 10 seeds', async (t) => {
  const r = await scoreSeeds('unison', SEEDS, { onlyListen: true });
  show(t, 'unison', r);
  assert.ok(pct(r) >= 90, `услышано ${pct(r).toFixed(0)} %`);
  assert.ok(r.other <= SEEDS.length / 10, `лишних ${r.other}`);
});
