// Прогресс Аккордия. Чистые функции; только load/save трогают хранилище.
const KEY = 'akkordiy:progress';
const clampStars = (n) => Math.min(3, Math.max(1, Math.round(Number(n) || 1)));

export function emptyState() {
  return {
    schemaVersion: 1,
    done: {},
    days: [],
    xp: 0,
    planetNames: {},
    planetColors: {},
    rewards: [],
    current: null,
    settings: { unlockAll: false, latencyMs: 0, voiceVolume: 1, tempoFactor: 1, fingerLegend: true, explainTaps: true },
  };
}

export function completeLesson(s, lessonId, stars, dateISO) {
  const st = clampStars(stars);
  const old = s.done[lessonId];
  const entry = old
    ? { ...old, stars: Math.max(old.stars, st), last: dateISO, times: old.times + 1 }
    : { stars: st, first: dateISO, last: dateISO, times: 1 };
  const gain = old ? Math.max(0, st - old.stars) * 10 : st * 10;
  return {
    ...s,
    done: { ...s.done, [lessonId]: entry },
    days: s.days.includes(dateISO) ? [...s.days] : [...s.days, dateISO],
    xp: s.xp + gain,
    current: null,
  };
}

export function isUnlocked(s, lessonId, order) {
  const i = order.indexOf(lessonId);
  if (i <= 0) return i === 0;
  return s.settings.unlockAll || Boolean(s.done[order[i - 1]]);
}

export function nextLesson(s, order) {
  return order.find((id) => !s.done[id]) ?? null;
}

/** Текущий шаг урока; `scores` — оценки пройденных шагов (число 0..1 или null), чтобы звёзды переживали перезагрузку. */
export function setCurrent(s, lessonId, step, scores = []) {
  return { ...s, current: { lessonId, step, scores: cleanScores(scores) } };
}

function cleanScores(v) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : null)).slice(0, 200);
}

export function planetDone(s, planet) {
  return planet.lessons.every((id) => Boolean(s.done[id]));
}

export function akkordiyLevel(xp) {
  return { level: 1 + Math.floor(xp / 100), into: xp % 100, need: 100 };
}

export function serialize(s) {
  return JSON.stringify(s);
}

export function parse(json) {
  let o;
  try { o = JSON.parse(json); } catch { o = null; }
  if (!o || typeof o !== 'object' || o.schemaVersion !== 1) {
    throw new Error('Это не файл прогресса Аккордия');
  }
  return normalize(o);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const HEX = /^#[0-9a-f]{6}$/i;
function colors(v) {
  const out = {};
  if (isObj(v)) for (const [k, c] of Object.entries(v)) if (typeof c === 'string' && HEX.test(c)) out[k] = c;
  return out;
}

function normalize(o) {
  const e = emptyState();
  const done = {};
  if (isObj(o.done)) {
    for (const [id, d] of Object.entries(o.done)) {
      if (!isObj(d)) continue;
      done[id] = {
        stars: clampStars(d.stars),
        first: typeof d.first === 'string' ? d.first : '',
        last: typeof d.last === 'string' ? d.last : '',
        times: isNum(d.times) && d.times >= 1 ? Math.floor(d.times) : 1,
      };
    }
  }
  const days = Array.isArray(o.days)
    ? [...new Set(o.days.filter((d) => typeof d === 'string' && DAY.test(d)))]
    : [];
  const st = isObj(o.settings) ? o.settings : {};
  const c = isObj(o.current) && typeof o.current.lessonId === 'string' && isNum(o.current.step)
    ? { lessonId: o.current.lessonId, step: o.current.step, scores: cleanScores(o.current.scores) } : null;
  return {
    schemaVersion: 1,
    done,
    days,
    xp: isNum(o.xp) && o.xp >= 0 ? o.xp : 0,
    planetNames: isObj(o.planetNames) ? { ...o.planetNames } : {},
    planetColors: colors(o.planetColors),
    rewards: Array.isArray(o.rewards) ? o.rewards.filter((r) => typeof r === 'string') : [],
    current: c,
    settings: {
      unlockAll: typeof st.unlockAll === 'boolean' ? st.unlockAll : e.settings.unlockAll,
      latencyMs: isNum(st.latencyMs) ? st.latencyMs : e.settings.latencyMs,
      voiceVolume: isNum(st.voiceVolume) ? st.voiceVolume : e.settings.voiceVolume,
      tempoFactor: st.tempoFactor === 0.8 ? 0.8 : 1,
      fingerLegend: typeof st.fingerLegend === 'boolean' ? st.fingerLegend : true,
      explainTaps: typeof st.explainTaps === 'boolean' ? st.explainTaps : true,
    },
  };
}

export function load(storage = globalThis.localStorage) {
  let raw = null;
  try { raw = storage.getItem(KEY); } catch { return emptyState(); }
  if (raw == null) return emptyState();
  try {
    return parse(raw);
  } catch {
    try { storage.setItem(KEY + ':broken', raw); } catch { /* ignore */ }
    return emptyState();
  }
}

export function save(s, storage = globalThis.localStorage) {
  storage.setItem(KEY, serialize(s));
}
