// «Нажми — объясню»: поиск терминов словарика в тексте и голосовые строки для объяснений.

const norm = (s) => s.toLowerCase().replaceAll('ё', 'е');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const L = '[\\p{L}\\p{N}]';

/** Шаблон одной формы: «слово*» — любое слово, начинающееся с основы; е и ё не различаются; пробел = любые пробелы. */
export function formPattern(form) {
  const stem = form.endsWith('*');
  const base = norm(stem ? form.slice(0, -1) : form).replace(/\s+/g, ' ');
  return esc(base).replaceAll('е', '[её]').replace(/ /g, '\\s+') + (stem ? `${L}*` : '');
}
/**
 * termRegExp(forms) — ЕДИНЫЙ поиск терминов для приложения и для теста «объяснено до использования»
 * (tests/terms.test.mjs). Целые слова, регистр не важен, длинные формы раньше коротких, «основа*» = любое окончание.
 */
export function termRegExp(forms, flags = 'iu', { exact = false } = {}) {
  const sorted = [...forms].sort((a, b) => b.length - a.length);
  const alt = sorted.map(formPattern).join('|');
  return new RegExp(exact ? `^(?:${alt})$` : `(?<!${L})(?:${alt})(?!${L})`, flags);
}

/** buildTermMatcher(terms) → {re, entries}: общая регулярка по всем формам и точная проверка «чей это термин». */
export function buildTermMatcher(terms) {
  const all = terms.flatMap((t) => (t.forms ?? []).map((f) => [f, t]));
  if (!all.length) return { re: null, entries: [] };
  return {
    re: termRegExp(all.map(([f]) => f), 'giu'),
    entries: terms.filter((t) => t.forms?.length).map((t) => ({ term: t, re: termRegExp(t.forms, 'iu', { exact: true }) })),
  };
}

/**
 * splitTerms(text, matcher, {once=true}) → [{text, term?}]: куски исходного текста, термины помечены.
 * once: подчёркивается только первое вхождение каждого термина в реплике.
 */
export function splitTerms(text, matcher, { once = true } = {}) {
  if (!text) return [];
  if (!matcher?.re) return [{ text }];
  const out = [], seen = new Set();
  let last = 0;
  matcher.re.lastIndex = 0;
  for (const m of text.matchAll(matcher.re)) {
    const term = matcher.entries.find((e) => e.re.test(m[0]))?.term;
    if (!term || (once && seen.has(term.id))) continue;
    seen.add(term.id);
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], term });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Голосовая строка термина: id `T-<id>`, голос читает explain (или tts, если есть). */
export function termLine(t) {
  const l = { id: `T-${t.id}`, text: t.explain };
  if (t.tts !== undefined) l.tts = t.tts;
  return l;
}
/** Голосовая строка длинного объяснения шага карточки howTo. */
export const stepLine = (step) => ({ id: `${step.id}-explain`, text: step.explain });

const FINGER_NAME = { p: 'Большой', i: 'Указательный', m: 'Средний', a: 'Безымянный', 1: 'Указательный', 2: 'Средний', 3: 'Безымянный', 4: 'Мизинец' };
/** Объяснение пальца (нажатие в легенде): готовая реплика «Это … буква …» из common.quiz и рука на картинке. */
export function fingerTerm(common, key) {
  const left = typeof key === 'number' || /^\d$/.test(String(key));
  return {
    id: `finger-${key}`,
    short: left ? `${FINGER_NAME[key]} палец, левая рука, ${key}` : `${FINGER_NAME[key]} палец: буква ${key}`,
    line: common.quiz.finger.is[key],
    show: { kind: 'hand', hand: left ? 'left' : 'right' },
  };
}
