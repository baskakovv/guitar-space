// «Нажми — объясню»: explain у шагов howTo, поиск терминов в тексте, голосовые строки, настройка explainTaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTermMatcher, splitTerms, termLine, stepLine, fingerTerm } from '../app/js/core/terms.js';
import { emptyState, parse } from '../app/js/store/progress.js';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const common = read('app/content/common.json');
const terms = read('app/content/terms.json');

test('у каждого шага howTo есть explain: буквальный, ≤140 символов, без эмодзи, с названием руки у p', () => {
  for (const g of ['p', 'fingers']) {
    assert.equal(common.howTo[g].length, 3);
    for (const s of common.howTo[g]) {
      assert.ok(typeof s.explain === 'string' && s.explain.length > 20, `${s.id}: explain`);
      assert.ok(s.explain.length <= 140, `${s.id}: ${s.explain.length}`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(s.explain), `${s.id}: эмодзи`);
      assert.ok(!/кочк/i.test(s.explain), `${s.id}: кочка`);
      assert.ok(/ладон|рук|струн|палец|пальц/i.test(s.explain), `${s.id}: буквальное действие`);
    }
  }
  assert.match(common.howTo.p[1].explain, /правой руки/);
  assert.equal(common.howTo.fingers[1].explain, 'Кончик пальца цепляет струну и тянет её к ладони. Потом отпускает.');
});
test('quiz finger-is-p: большой палец правой руки, лягушка только картинка', () => {
  const l = common.quiz.finger.is.p;
  assert.equal(l.text, 'Это большой палец правой руки, наша лягушка, буква p.');
  assert.equal(l.tts, 'Это большой палец правой руки, наша лягушка, буква пэ.');
});

test('splitTerms: находит словоформы, регистр и ё/е не важны, длинные формы раньше коротких', () => {
  const m = buildTermMatcher([
    { id: 'grif', forms: ['гриф', 'грифа'] },
    { id: 'lad', forms: ['лад', 'лада', 'ладу'] },
    { id: 'otkr', forms: ['открытая струна', 'открытой струны'] },
    { id: 'struna', forms: ['струна', 'струны', 'струну'] },
  ]);
  const seg = splitTerms('Пальцы бегают по Грифу? Нет: по грифа ладу.', m);
  assert.deepEqual(seg.map(s => s.text).join(''), 'Пальцы бегают по Грифу? Нет: по грифа ладу.');
  assert.deepEqual(seg.filter(s => s.term).map(s => [s.text, s.term.id]), [['грифа', 'grif'], ['ладу', 'lad']]);
  const s2 = splitTerms('Сыграй открытую струну.', m);
  assert.deepEqual(s2.filter(s => s.term).map(s => s.term.id), ['struna']); // «открытую» — другая форма, «струну» — термин
  const s3 = splitTerms('Это открытая струна и ещё струны.', m);
  assert.deepEqual(s3.filter(s => s.term).map(s => [s.text, s.term.id]), [['открытая струна', 'otkr'], ['струны', 'struna']]);
  assert.deepEqual(splitTerms('гриффон лады', m).filter(s => s.term), []); // не часть другого слова
  assert.deepEqual(splitTerms('Ёлка', m), [{ text: 'Ёлка' }]);
  assert.deepEqual(splitTerms('', m), []);
});
test('splitTerms на настоящем словарике: каждое слово словаря находится', () => {
  const m = buildTermMatcher(terms);
  for (const t of terms) {
    const seg = splitTerms(`Тут ${t.forms[0]} есть.`, m);
    assert.ok(seg.some(s => s.term), `${t.id}: форма «${t.forms[0]}» не найдена`);
  }
});

test('голосовые строки: терм T-<id> (tts если есть), шаг howTo <id>-explain, палец — готовая «is»-строка', () => {
  const t = { id: 'grif', explain: 'Гриф — ручка.', tts: 'Гриф ручка.' };
  assert.deepEqual(termLine(t), { id: 'T-grif', text: 'Гриф — ручка.', tts: 'Гриф ручка.' });
  assert.deepEqual(termLine({ id: 'lad', explain: 'Лад.' }), { id: 'T-lad', text: 'Лад.' });
  assert.deepEqual(stepLine({ id: 'C-howTo-p-2', explain: 'Толкни.' }), { id: 'C-howTo-p-2-explain', text: 'Толкни.' });
  const f = fingerTerm(common, 'p');
  assert.equal(f.line.id, 'C-quiz-finger-is-p');
  assert.ok(f.short.length <= 40 && f.short.includes('Большой'));
  assert.equal(f.show.kind, 'hand');
  assert.equal(fingerTerm(common, 2).show.hand, 'left');
});

test('settings.explainTaps: по умолчанию true, булево сохраняется, мусор → true', () => {
  assert.equal(emptyState().settings.explainTaps, true);
  const mk = v => parse(JSON.stringify({ ...emptyState(), settings: { explainTaps: v } })).settings.explainTaps;
  assert.equal(mk(false), false);
  assert.equal(mk(true), true);
  assert.equal(mk('нет'), true);
});
