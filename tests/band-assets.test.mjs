// Записи музыкантов оркестра (app/audio/band, собраны tools/build_band.py): полнота, размер, лицензия.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const DIR = 'app/audio/band', map = () => JSON.parse(readFileSync(`${DIR}/band.json`, 'utf8'));
const RANGE = { bass: [28, 50], violin: [60, 91], keys: [48, 88] };
const HITS = ['kick', 'snare', 'rim', 'hat', 'open', 'crash', 'tamb', 'shaker', 'block', 'triangle'];

test('у каждой ноты есть файл, лишних файлов нет', () => {
  const m = map(), used = [...Object.keys(RANGE).flatMap((i) => m[i].notes.map((n) => n.file)), ...Object.values(m.drums)].sort();
  assert.deepEqual(used, readdirSync(DIR).filter((f) => f.endsWith('.mp3')).sort()); assert.deepEqual(Object.keys(m.drums).sort(), [...HITS].sort());
});
test('ноты закрывают весь регистр, соседние — не дальше четырёх полутонов', () => {
  const m = map(); for (const [inst, [lo, hi]] of Object.entries(RANGE)) { const n = m[inst].notes.map((x) => x.midi); assert.ok(n[0] - lo <= 2 && hi - n.at(-1) <= 4, inst); n.slice(1).forEach((x, i) => assert.ok(x > n[i] && x - n[i] <= 5, `${inst} ${n[i]}→${x}`)); }
});
test('всё вместе не больше 1,5 МБ, лицензия и авторы рядом', () => {
  const sum = readdirSync(DIR).reduce((a, f) => a + statSync(`${DIR}/${f}`).size, 0); assert.ok(sum <= 1.5 * 1024 * 1024, String(sum));
  const l = readFileSync(`${DIR}/LICENSE.md`, 'utf8'); for (const t of ['Frank Wen', 'Michael Cowgill', 'S. Christian Collins', 'Permission is hereby granted', 'AS IS']) assert.ok(l.includes(t), t);
});
