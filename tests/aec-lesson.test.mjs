// Task 7b, раунд 2 (ревью Fable): урок целиком — окно настройки (tuneEars) → шаг «say» → шаг с песней. Фильтр учится
// по правилу mic.js, шаг слушает с запасным путём. 12 seed на сценарий; пороги с запасом к измеренному (отчёт, раунд 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreLessons } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 12 }, (_, i) => 301 + i);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, name, r) => t.diagnostic(`${name}: услышано ${r.hits}/${r.notes}${r.notes ? ` (${pct(r).toFixed(0)} %)` : ''}, лишних ${r.extra} (с высотой ${r.pitchedExtra}), сошёлся к шагу ${r.conv}/${SEEDS.length}; ${r.per.join(' ')}`);

// C1: пока Аккордий говорит (шаг «say»), ребёнок бренчит. Раньше фильтр учился на гитаре и к шагу был сломан:
// −6 дБ — 11 % нот, +6 дБ — 1 %. Теперь сошедшийся фильтр вне окна настройки заморожен. Измерено: 100 % (прежде 92 % и 89 %).
test('C1: child plays during a «say» step before the song (12 seeds): ≥ 95 % heard at −6 dB and at +6 dB', async (t) => {
  for (const [name, relDb] of [['−6 dB', -6], ['+6 dB', 6]]) {
    const r = await scoreLessons(SEEDS, { pre: 'rich', sayStep: { dur: 4, noodle: true, relDb } });
    show(t, `say + бренчит ${name}`, r);
    assert.ok(pct(r) >= 95, `${name}: ${pct(r).toFixed(0)} %`);
    assert.ok(r.conv >= SEEDS.length - 1, `к шагу сошёлся ${r.conv}`);
  }
});
