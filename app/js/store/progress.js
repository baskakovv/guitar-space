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
    rewards: [],
    current: null,
    settings: { unlockAll: false, latencyMs: 0, voiceVolume: 1 },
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

export function setCurrent(s, lessonId, step) {
  return { ...s, current: { lessonId, step } };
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
  const e = emptyState();
  return { ...e, ...o, settings: { ...e.settings, ...(o.settings || {}) } };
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
