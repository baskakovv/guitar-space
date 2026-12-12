import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, parse, serialize } from '../app/js/store/progress.js';
test('settings.headphones: по умолчанию false, булево сохраняется, мусор → false', () => {
  assert.equal(emptyState().settings.headphones, false);
  const mk = (v) => parse(JSON.stringify({ ...emptyState(), settings: { headphones: v } })).settings.headphones;
  assert.equal(mk(true), true); assert.equal(mk(false), false); assert.equal(mk('yes'), false); assert.equal(mk(1), false);
});
test('settings.aec: итог проверки звука; по умолчанию null, поля приводятся к безопасным', () => {
  assert.equal(emptyState().settings.aec, null);
  const mk = (v) => parse(JSON.stringify({ ...emptyState(), settings: { aec: v } })).settings.aec;
  const good = { delayMs: 142.5, erleDb: 27.3, falseEvents: 0, heard: 5, ok: true, at: '2026-12-12T18:00:00.000Z' };
  assert.deepEqual(mk(good), good);
  assert.equal(mk('x'), null); assert.equal(mk([]), null); assert.equal(mk(null), null);
  assert.deepEqual(mk({ delayMs: 'a', erleDb: NaN, falseEvents: -2, heard: 7.6, ok: 'yes', at: 5 }),
    { delayMs: null, erleDb: null, falseEvents: 0, heard: 7, ok: false, at: '' });
  const s = { ...emptyState(), settings: { ...emptyState().settings, aec: good, headphones: true } };
  assert.deepEqual(parse(serialize(s)), s);
});
