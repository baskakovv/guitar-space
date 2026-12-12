// Прогресс Аккордия. Чистые функции; только load/save трогают хранилище.
import { starsForAccuracy } from '../core/judge.js';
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
    songs: {},
    settings: { unlockAll: false, latencyMs: 0, voiceVolume: 1, musicVolume: 1, tempoFactor: 1, fingerLegend: true, explainTaps: true, orchestraSolo: false, headphones: false, aec: null },
  };
}

const SONG_LEVELS = ['green', 'yellow', 'red'];
const songStars = starsForAccuracy;
/** Лучший результат по песне и уровню: {accuracy 0..1, tempo, stars}. Хуже прежнего не затирает. */
export function recordSong(s, songId, level, { accuracy, tempo }) {
  const prev = s.songs?.[songId]?.[level];
  if (prev && (prev.accuracy > accuracy || (prev.accuracy === accuracy && prev.tempo >= tempo))) return s; // при равной точности лучше более высокий темп
  const entry = { accuracy, tempo, stars: songStars(accuracy) };
  return { ...s, songs: { ...(s.songs ?? {}), [songId]: { ...(s.songs?.[songId] ?? {}), [level]: entry } } };
}
function cleanSongs(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [id, lv] of Object.entries(raw)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype' || !isObj(lv)) continue;
    const e = {};
    for (const l of SONG_LEVELS) {
      const r = lv[l];
      if (!isObj(r) || !isNum(r.accuracy) || !isNum(r.tempo)) continue;
      const accuracy = Math.min(1, Math.max(0, r.accuracy));
      e[l] = { accuracy, tempo: r.tempo, stars: songStars(accuracy) };
    }
    if (Object.keys(e).length) out[id] = e;
  }
  return out;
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
  if (s.settings.unlockAll) return true; // папа открыл всё: любой id, даже которого нет в порядке
  const i = order.indexOf(lessonId);
  if (i <= 0) return i === 0;
  return Boolean(s.done[order[i - 1]]);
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
    planetNames: cleanNames(o.planetNames),
    planetColors: colors(o.planetColors),
    rewards: Array.isArray(o.rewards) ? o.rewards.filter((r) => typeof r === 'string') : [],
    current: c,
    songs: cleanSongs(o.songs),
    settings: {
      unlockAll: typeof st.unlockAll === 'boolean' ? st.unlockAll : e.settings.unlockAll,
      latencyMs: isNum(st.latencyMs) ? Math.min(300, Math.max(0, st.latencyMs)) : e.settings.latencyMs, // как у степпера папы: 0–300 мс
      voiceVolume: isNum(st.voiceVolume) ? st.voiceVolume : e.settings.voiceVolume,
      musicVolume: isNum(st.musicVolume) ? Math.min(1, Math.max(0, st.musicVolume)) : e.settings.musicVolume,
      tempoFactor: st.tempoFactor === 0.8 ? 0.8 : 1,
      fingerLegend: typeof st.fingerLegend === 'boolean' ? st.fingerLegend : true,
      explainTaps: typeof st.explainTaps === 'boolean' ? st.explainTaps : true,
      orchestraSolo: st.orchestraSolo === true, // «Сам» под оркестр (по умолчанию тихий метроном)
      headphones: st.headphones === true, // играем в наушниках: эхоподавление и его гейты выключены
      aec: cleanAec(st.aec), // итог последней проверки звука
    },
  };
}

/** Имена планет: только строки (числа приводим), не длиннее 24 символов. */
function cleanNames(n) {
  const out = {};
  if (!isObj(n)) return out;
  for (const [k, v] of Object.entries(n)) {
    if (typeof v === 'string' || isNum(v)) out[k] = String(v).slice(0, 24);
  }
  return out;
}

/** Итог проверки звука (экран soundcheck): {delayMs, erleDb, falseEvents, heard, ok, at} или null. */
function cleanAec(a) {
  if (!isObj(a)) return null;
  const num = (v) => (isNum(v) ? v : null);
  const cnt = (v) => (isNum(v) && v > 0 ? Math.floor(v) : 0);
  return {
    delayMs: num(a.delayMs),
    erleDb: num(a.erleDb),
    falseEvents: cnt(a.falseEvents),
    heard: cnt(a.heard),
    ok: a.ok === true,
    at: typeof a.at === 'string' ? a.at : '',
  };
}

const BROKEN_KEEP = 3;
/** Копия испорченного файла для папы: до трёх штук `:broken-<время>` (вторая порча не стирает первую; та же порча подряд не плодит копии). */
function keepBroken(raw, storage) {
  try {
    let idx = [];
    try { const a = JSON.parse(storage.getItem(KEY + ':broken-index') ?? '[]'); if (Array.isArray(a)) idx = a.filter((x) => typeof x === 'string'); } catch { /* ignore */ }
    if (idx.length && storage.getItem(`${KEY}:broken-${idx[idx.length - 1]}`) === raw) return; // тот же испорченный файл уже сохранён
    let id = `${Date.now()}`;
    while (idx.includes(id)) id += 'x';
    storage.setItem(`${KEY}:broken-${id}`, raw);
    idx.push(id);
    const drop = idx.splice(0, Math.max(0, idx.length - BROKEN_KEEP));
    storage.setItem(KEY + ':broken-index', JSON.stringify(idx)); // сначала индекс, потом удаления: сбой на удалении оставит лишнюю копию, но не потеряет индекс
    for (const old of drop) { try { storage.removeItem(`${KEY}:broken-${old}`); } catch { /* ignore */ } }
  } catch { /* ignore */ }
}

export function load(storage = globalThis.localStorage) {
  let raw = null;
  try { raw = storage.getItem(KEY); } catch { return emptyState(); }
  if (raw == null) return emptyState();
  try {
    return parse(raw);
  } catch {
    keepBroken(raw, storage);
    return emptyState();
  }
}

export function save(s, storage = globalThis.localStorage) {
  storage.setItem(KEY, serialize(s));
}
