// «Объяснено до использования»: ни один термин словарика не звучит в уроках раньше шага introducedAt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const ORDER = [...Array(6)].map((_, i) => `K${i + 1}`).concat([...Array(10)].map((_, i) => `Z${i + 1}`));
const terms = read('app/content/terms.json');
const norm = s => s.toLowerCase().replaceAll('ё', 'е');

// Плоский список шагов в порядке курса; у шага — все его реплики (text, tts, подписи вариантов и карточек) и id этих реплик.
const units = [];
for (const lid of ORDER) {
  const lesson = read(`app/content/lessons/${lid}.json`);
  for (const [i, step] of lesson.steps.entries()) {
    const ids = [], texts = [];
    (function walk(o) {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      if (typeof o.id === 'string' && typeof o.text === 'string') { ids.push(o.id); texts.push(o.text); if (o.tts) texts.push(o.tts); }
      if (typeof o.label === 'string') texts.push(o.label);
      for (const [k, v] of Object.entries(o)) if (k !== 'dad' && k !== 'show') walk(v);
    })(step);
    if (typeof step.id === 'string' && !ids.includes(step.id)) ids.push(step.id);
    units.push({ lesson: lid, index: i, ids, text: norm(texts.join(' \n ')) });
  }
}
const L = '[\\p{L}\\p{N}]';
// Форма вида «верх*» — основа: подходят все слова, начинающиеся с неё («верхний», «верхней»).
const formRe = f => (f.endsWith('*') ? `${norm(f).slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\p{L}*` : norm(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const matcher = forms => new RegExp(`(?<!${L})(?:${forms.map(formRe).join('|')})(?!${L})`, 'u');
const unitOf = id => units.findIndex(u => u.ids.includes(id));

test('словарик: поля и ограничения', () => {
  const seen = new Set();
  for (const t of terms) {
    assert.match(t.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, t.id);
    assert.ok(!seen.has(t.id), `повтор id ${t.id}`); seen.add(t.id);
    assert.ok(t.word && Array.isArray(t.forms) && t.forms.length, `${t.id}: word и forms`);
    for (const f of t.forms) assert.equal(f, f.toLowerCase(), `${t.id}: форма «${f}» должна быть строчной`);
    if (t.introForms !== undefined) assert.ok(Array.isArray(t.introForms) && t.introForms.length, `${t.id}: introForms`);
    assert.ok(t.short && t.short.length <= 40, `${t.id}: short ≤ 40 (${t.short?.length})`);
    assert.ok(t.explain && t.explain.length <= 140, `${t.id}: explain ≤ 140 (${t.explain?.length})`);
    if (t.tts !== undefined) assert.ok(typeof t.tts === 'string' && t.tts.length > 0, `${t.id}: tts`);
    if (t.show !== undefined) assert.ok(['guitar', 'strings', 'fretboard', 'hand', 'tab', 'exercise', 'note', 'sprite'].includes(t.show.kind), `${t.id}: show.kind`);
    for (const s of [t.short, t.explain, t.tts ?? '']) assert.ok(!/\p{Extended_Pictographic}/u.test(s), `${t.id}: эмодзи`);
    assert.ok(!/\d/.test(t.explain), `${t.id}: цифры в explain только словами`);
  }
});

test('introducedAt: шаг существует и сам содержит термин', () => {
  const bad = [];
  for (const t of terms) {
    const u = unitOf(t.introducedAt);
    if (u < 0) { bad.push(`${t.id}: нет шага ${t.introducedAt}`); continue; }
    if (!matcher(t.forms).test(units[u].text)) bad.push(`${t.id}: шаг ${t.introducedAt} не содержит термин`);
    // шаг должен ОБЪЯСНЯТЬ термин, а не просто упоминать: в нём есть одна из ключевых фраз introForms
    if (t.introForms && !t.introForms.some(k => units[u].text.includes(norm(k)))) bad.push(`${t.id}: шаг ${t.introducedAt} упоминает, но не объясняет (нет ни одной из introForms)`);
  }
  assert.deepEqual(bad, []);
});

test('термин не звучит раньше шага introducedAt (порядок курса К.1…К.6, З.1…З.10)', () => {
  const bad = [];
  for (const t of terms) {
    const at = unitOf(t.introducedAt);
    if (at < 0) continue;
    const re = matcher(t.forms);
    for (let i = 0; i < at; i++) if (re.test(units[i].text)) { bad.push(`${t.id}: раньше объяснения, в ${units[i].ids[0]} (объяснён в ${t.introducedAt})`); break; }
  }
  assert.deepEqual(bad, []);
});
