// Песенник: вшитая alphaTab грузится по требованию, один раз; лицензия лежит рядом.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAlphaTab } from '../app/js/songbook/alphatab.js';

test('loadAlphaTab: модуль с ScoreLoader и AlphaTexImporter, промис общий', async () => {
  const p1 = loadAlphaTab(), p2 = loadAlphaTab();
  assert.equal(p1, p2);
  const at = await p1;
  assert.equal(typeof at.importer.ScoreLoader.loadScoreFromBytes, 'function');
  assert.equal(typeof at.importer.AlphaTexImporter, 'function');
});
test('loadAlphaTab: после ошибки загрузки можно попробовать снова', async () => {
  const bad = new URL('../app/vendor/alphatab/нет-такого.mjs', import.meta.url).href;
  await assert.rejects(() => loadAlphaTab(bad));
  await assert.rejects(() => loadAlphaTab(bad)); // не залипает на старом промисе
});
test('лицензия alphaTab (MPL-2.0) лежит рядом с кодом', () => {
  assert.match(readFileSync(new URL('../app/vendor/alphatab/LICENSE', import.meta.url), 'utf8'), /MPL-2\.0/);
});
