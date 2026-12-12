// Task 7b, раунд правок 1: ребёнок играет вместе с приложением. Ядро AEC с постфильтром + настоящий mic.js + playlog,
// по 20 seed на сценарий, проверки — по долям. Шаг слушает (mic.listening) с 4 с (песня, щелчки) или 3,5 с (одиночный
// щипок): фильтр в это время не учится. Лишние онсеты: echo — не рядом с нотой ребёнка (эхо, речь; гейт обязан отсечь),
// kid — у ноты ребёнка, но не та высота или без высоты (две звенящие ноты сразу — предел YIN, не эхо).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, kind, r) => t.diagnostic(`${kind}: услышано ${r.hits}/${r.notes} (${pct(r).toFixed(0)} %), лишних в окне слушания ${r.other} (эхо ${r.echoFalse}, у ноты ребёнка ${r.childErr}); ${r.per.join(' ')}`);

// Песня: ребёнок на каждую долю (ми/си/соль, ±40 мс, −6 ± 3 дБ к эху), приложение ведёт мелодию колокольчиком на
// октаву выше, бас через долю, щелчки; до песни — речь, «вжух», разминка оркестра.
test('play-along song, child at −6 dB: ≥ 85 % notes heard, ≤ 1 extra onset per 10 notes, 0 from echo (20 seeds)', async (t) => {
  const r = await scoreSeeds('song', SEEDS, { onlyListen: true });
  show(t, 'song', r);
  assert.ok(pct(r) >= 85, `услышано ${pct(r).toFixed(0)} %`);
  assert.ok(r.other <= r.notes / 10, `лишних ${r.other} на ${r.notes} нот`);
  assert.equal(r.echoFalse, 0);
});

// Метроном: ребёнок играет точно на щелчок (±25 мс). «Новый звук» опоры (щелчок) не должен отнимать ноту ребёнка.
test('metronome clicks, child on every click: ≥ 90 % heard, 0 false onsets from the clicks (20 seeds)', async (t) => {
  const r = await scoreSeeds('clicks', SEEDS, { onlyListen: true });
  show(t, 'clicks', r);
  assert.ok(pct(r) >= 90, `услышано ${pct(r).toFixed(0)} %`);
  assert.equal(r.echoFalse, 0, 'щелчок или речь приняты за ноту');
  assert.ok(r.childErr <= 0.03 * r.notes, `ошибок высоты у нот ребёнка ${r.childErr}`);
});

test('double-talk: single pluck E4 at −6 dB on a new app sound: ≥ 85 % heard, no extra onsets (20 seeds)', async (t) => {
  const r = await scoreSeeds('doubleTalk', SEEDS, { onlyListen: true });
  show(t, 'doubleTalk', r);
  assert.ok(pct(r) >= 85, `услышано ${pct(r).toFixed(0)} %`);
  assert.equal(r.other, 0);
});

// Унисон: колокольчик приложения E5 + ребёнок E4; затем отдельно E5 и щипок приложения E4 — единственный звук
// приложения в регистре ребёнка (правило playlog: та же высота принимается только с большим запасом).
test('unison: app bell E5 + child E4 → E4 heard on ≥ 95 % seeds, app notes never accepted (20 seeds)', async (t) => {
  const r = await scoreSeeds('unison', SEEDS, { onlyListen: true });
  show(t, 'unison', r);
  assert.ok(pct(r) >= 95, `услышано ${pct(r).toFixed(0)} %`);
  assert.equal(r.other, 0);
});
