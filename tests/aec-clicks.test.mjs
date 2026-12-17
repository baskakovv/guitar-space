// Task 7b: метроном и «двойной разговор». Как aec-play.test.mjs: 40 seed, пороги по долям с запасом к измеренному.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSeeds } from './fixtures/aec-signals.mjs';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const pct = (r) => (100 * r.hits) / r.notes;
const show = (t, kind, r) => t.diagnostic(`${kind}: услышано ${r.hits}/${r.notes} (${pct(r).toFixed(0)} %), лишних в окне слушания ${r.other} (эхо ${r.echoFalse}, у ноты ребёнка ${r.childErr}) на ${r.seedsWithFalse}/${r.per.length} seed; ${r.per.filter((x) => x.includes('[') || !/:(\d+)\/\1\b/.test(x)).join(' ')}`);

// Ребёнок точно на щелчок (±25 мс): «новый звук» опоры не отнимает его ноту. Измерено: 100 %, 0 от щелчков (прежде 96 %).
test('metronome clicks, child on every click (40 seeds): ≥ 97 % heard, click-caused ≤ 1 per 200 notes, pitch errors ≤ 3 %', async (t) => {
  const r = await scoreSeeds('clicks', SEEDS, { onlyListen: true });
  show(t, 'clicks', r);
  assert.ok(pct(r) >= 97, `услышано ${pct(r).toFixed(0)} %`);
  assert.ok(r.echoFalse <= r.notes / 200, `щелчок или речь приняты за ноту: ${r.echoFalse}`);
  assert.ok(r.childErr <= 0.03 * r.notes, `ошибок высоты у нот ребёнка ${r.childErr}`);
});

// Одиночный щипок E4 (−6 дБ) на новый звук приложения. Измерено: 33/40 (83 %), 13 лишних: речь и
// оркестр приложения (прежний общий гейт давал 2, но глушил и ребёнка; шаги не слушают, пока говорит Аккордий).
test('double-talk: single pluck E4 at −6 dB on a new app sound (40 seeds): ≥ 75 % heard, ≤ 1 extra per 2 seeds', async (t) => {
  const r = await scoreSeeds('doubleTalk', SEEDS, { onlyListen: true });
  show(t, 'doubleTalk', r);
  assert.ok(pct(r) >= 75, `услышано ${pct(r).toFixed(0)} %`);
  assert.ok(r.other <= SEEDS.length / 2, `лишних ${r.other}`);
});
