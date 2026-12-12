// Task 7b, раунд правок 1: ребёнка нет — микрофон не должен «слышать» ничего. Ядро AEC с постфильтром + mic.js,
// 20 seed, считаются все онсеты за весь сценарий (и до схождения фильтра тоже).
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const show = (t, kind, r) => t.diagnostic(`${kind}: лишних онсетов ${r.other} на ${r.seedsWithFalse}/${r.per.length} seed (${((60 * r.other) / r.secs).toFixed(2)} в минуту); ${r.per.filter((x) => x.includes('[')).join(' ') || 'нигде'}`);

// 10 с: голос Аккордия, оркестр (вне регистра ребёнка), щипки ми/соль на октаву выше, мягкое ограничение в динамике.
test('echo only, 10 s: 0 false onsets on ≥ 18 of 20 seeds', async (t) => {
  const r = await scoreSeeds('echoOnly', SEEDS);
  show(t, 'echoOnly', r);
  assert.ok(SEEDS.length - r.seedsWithFalse >= 18, `чисто только на ${SEEDS.length - r.seedsWithFalse} seed`);
  assert.ok(r.other <= 2, `всего лишних ${r.other}`);
});

// 8 с речи и оркестра, ребёнка нет (с «вжухом» и без).
test('speech + orchestra, no child, 8 s: ≤ 1 false onset over 20 seeds (with «вжух»), ≤ 2 without', async (t) => {
  const a = await scoreSeeds('erle', SEEDS);
  show(t, 'erle + вжух', a);
  assert.ok(a.other <= 1, `лишних ${a.other}`);
  const b = await scoreSeeds('erle', SEEDS, { opts: {} });
  show(t, 'erle без вжуха', b);
  assert.ok(b.other <= 2, `лишних ${b.other}`);
});

// Опора — только чистые тоны или щелчки (колокольчик на одной ноте, мелодия колокольчиком, метроном), ребёнка нет.
// С «вжухом» в начале фильтр знает всю полосу — лишних нет. Без него фильтр, выученный лишь на частотах колокольчиков,
// новый тон в том же бине гасит плохо: мелодия колокольчиком даёт лишние онсеты (известный предел, см. отчёт; поэтому
// урок начинается с «вжуха», если фильтр не сошёлся, — audio/tune-ears.js).
test('narrowband reference, no child: 0 false onsets after «вжух» (10 seeds); without it bells/clicks 0, bell melody ≤ 12', async (t) => {
  const S10 = SEEDS.slice(0, 10);
  for (const kind of ['bells', 'clickTrack', 'bellMelody']) {
    const a = await scoreSeeds(kind, S10, { opts: { whoosh: 0.3 } });
    const b = await scoreSeeds(kind, S10, { opts: {} });
    show(t, `${kind} + вжух`, a);
    show(t, `${kind} без вжуха`, b);
    assert.equal(a.other, 0, `${kind} + вжух: ${a.other}`);
    assert.ok(b.other <= (kind === 'bellMelody' ? 12 : 0), `${kind}: ${b.other}`);
  }
});
