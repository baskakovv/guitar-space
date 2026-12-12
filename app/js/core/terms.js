// «Нажми — объясню»: поиск терминов словарика в тексте и голосовые строки для объяснений.

const norm = (s) => s.toLowerCase().replaceAll('ё', 'е');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const L = '[\\p{L}\\p{N}]';

/** buildTermMatcher(terms) → {re, byForm}. Формы любого регистра, е и ё не различаются, длинные формы раньше коротких. */
export function buildTermMatcher(terms) {
  const byForm = new Map();
  for (const t of terms) for (const f of t.forms ?? []) byForm.set(norm(f).replace(/\s+/g, ' '), t);
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length);
  if (!forms.length) return { re: null, byForm };
  const alt = forms.map((f) => esc(f).replaceAll('е', '[её]').replace(/ /g, '\\s+')).join('|');
  return { re: new RegExp(`(?<!${L})(?:${alt})(?!${L})`, 'giu'), byForm };
}

/** splitTerms(text, matcher) → [{text, term?}]: куски исходного текста, термины помечены. */
export function splitTerms(text, matcher) {
  if (!text) return [];
  if (!matcher?.re) return [{ text }];
  const out = [];
  let last = 0;
  matcher.re.lastIndex = 0;
  for (const m of text.matchAll(matcher.re)) {
    const term = matcher.byForm.get(norm(m[0]).replace(/\s+/g, ' '));
    if (!term) continue;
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
