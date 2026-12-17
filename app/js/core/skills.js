// Навыки: что у ребёнка выходит, что нет, и сколько подсказывать. Чистые функции, хранит store/progress.js (поле skills).
// Запись: {ok, miss, run, hint, last}. run > 0 — верных подряд, run < 0 — ошибок подряд.
// hint: 0 — палец и лад, 1 — только лад, 2 — только название ноты, 3 — «найди сам».
export const HINT_MAX = 3;
export const SKILLS_MAX = 400;
const UP_AFTER = 3;   // столько верных подряд убирают одну подсказку
const DOWN_AFTER = 2; // столько ошибок подряд возвращают её
const FORGET_DAYS = 14;
const UNKNOWN = 2;    // незнакомое слабее любого знакомого (у знакомого не больше 1 + 1)

export const skillId = {
  note: (sf) => `n:${sf}`,
  rhythm: (pattern) => `r:${pattern}`,
  piece: (song, level, [from, to]) => `s:${song}:${level}:${from}-${to}`,
  chord: (name) => `c:${name}`,
};

export function recordSkill(skills, id, ok, dateISO) {
  const e = skills[id] ?? { ok: 0, miss: 0, run: 0, hint: 0, last: '' };
  const run = ok ? Math.max(0, e.run) + 1 : Math.min(0, e.run) - 1;
  let { hint } = e;
  if (ok && run % UP_AFTER === 0) hint = Math.min(HINT_MAX, hint + 1);
  if (!ok && run % DOWN_AFTER === 0) hint = Math.max(0, hint - 1);
  return { ...skills, [id]: { ok: e.ok + (ok ? 1 : 0), miss: e.miss + (ok ? 0 : 1), run, hint, last: dateISO } };
}

export const hintFor = (skills, id) => skills?.[id]?.hint ?? 0;

/** Насколько пора повторить: доля ошибок (0..1) плюс давность (0..1 за две недели). Незнакомое — 2. */
export function weakness(entry, dateISO) {
  if (!entry) return UNKNOWN;
  const total = entry.ok + entry.miss;
  const days = (Date.parse(dateISO) - Date.parse(entry.last)) / 86400000;
  const age = Number.isFinite(days) ? Math.min(FORGET_DAYS, Math.max(0, days)) / FORGET_DAYS : 1;
  return (total ? entry.miss / total : 0) + age;
}

/** До n самых слабых из ids; при равенстве порядок ids сохраняется. */
export const weakest = (skills, ids, dateISO, n) => ids
  .map((id) => ({ id, w: weakness(skills?.[id], dateISO) }))
  .sort((a, b) => b.w - a.w).slice(0, n).map((x) => x.id);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Навыки из файла прогресса: мусор отброшен, лишние (самые давние) забыты. */
export function cleanSkills(raw) {
  if (!isObj(raw)) return {};
  const list = [];
  for (const [id, e] of Object.entries(raw)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype' || !isObj(e)) continue;
    list.push([id, {
      ok: count(e.ok), miss: count(e.miss), run: Number.isFinite(e.run) ? Math.trunc(e.run) : 0,
      hint: Math.min(HINT_MAX, count(e.hint)), last: typeof e.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.last) ? e.last : '',
    }]);
  }
  if (list.length > SKILLS_MAX) list.sort((a, b) => (a[1].last < b[1].last ? 1 : a[1].last > b[1].last ? -1 : 0)).length = SKILLS_MAX;
  return Object.fromEntries(list);
}
