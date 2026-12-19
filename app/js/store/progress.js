// Прогресс Аккордия. Чистые функции; только load/save трогают хранилище.
import { starsForAccuracy } from '../core/judge.js';
import { cleanSkills, recordSkill } from '../core/skills.js';
import { SESSION_MIN } from '../core/session.js';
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
    trainings: {},
    skills: {}, // что выходит, а что нет: core/skills.js
    fuel: { sec: 0 }, // набранное топливо: core/fuel.js
    rhythm: { kid: {}, dad: {} }, // Репетиционная: {id уровня: {best, stars}}; папины рекорды ни на что больше не влияют
    look: { cap: null, decor: {} }, // кепка на Аккордии и вещи каюты: core/ship.js
    care: { day: '', done: [] }, // уход за Аккордием сегодня
    stringsCheckedDay: null,
    dayPick: null,
    settings: { unlockAll: false, latencyMs: 0, voiceVolume: 1, musicVolume: 1, tempoFactor: 1, fingerLegend: true, explainTaps: true, orchestraSolo: false, rhythmStrict: false, sessionMin: 15, headphones: false, aec: null, measuredLatencyMs: null, inputId: null, inputLabel: null },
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

// ---- Тренировки ----
export const TRAINING_CAPS = [[10, 'cap-green', 'Зелёная кепка'], [20, 'cap-turquoise', 'Бирюзовая кепка'], [30, 'cap-purple', 'Фиолетовая кепка'], [45, 'cap-rainbow', 'Радужная кепка']];

/** Итог тренировки: звёзды, точность и ступень темпа (≥ 2★) — только максимумы; день — в копилку. newRecord — лучше прошлого (не в первый раз). */
export function recordTraining(s, id, { stars, accuracy, tempo, dateISO }) {
  const prev = s.trainings?.[id];
  const st = clampStars(stars);
  const acc = Math.min(1, Math.max(0, Number(accuracy) || 0));
  const prevBest = prev?.best ?? 0, prevTempo = prev?.tempo ?? 0;
  const tempoUp = st >= 2 && isNum(tempo) && tempo > prevTempo;
  const entry = {
    stars: Math.max(prev?.stars ?? 0, st),
    best: Math.max(prevBest, acc),
    tempo: tempoUp ? tempo : prevTempo,
    plays: (prev?.plays ?? 0) + 1,
    last: dateISO,
  };
  const state = addDay({ ...s, trainings: { ...(s.trainings ?? {}), [id]: entry } }, dateISO);
  // рекорд — только когда есть с чем сравнить: первая игра тренировки рекордом не считается
  return { state, newRecord: (prev?.plays ?? 0) > 0 && (acc > prevBest || tempoUp) };
}

/** Попытка сыграть знакомое (нота, ритм, кусочек, аккорд): id — из skillId. */
export const practice = (s, id, ok, dateISO) => ({ ...s, skills: recordSkill(s.skills ?? {}, id, ok, dateISO) });

/** Заправка: сколько секунд знакомого сыграно. */
export const addFuel = (s, sec) => ({ ...s, fuel: { sec: Math.max(0, (s.fuel?.sec ?? 0) + (Number.isFinite(sec) ? sec : 0)) } });

/** Уровень Репетиционной сыгран: who — 'kid' | 'dad'. Рекорд только растёт; оценки не было — всё как есть. */
export function recordRhythm(s, who, id, accuracy) {
  if ((who !== 'kid' && who !== 'dad') || !isNum(accuracy)) return s;
  const acc = Math.min(1, Math.max(0, accuracy)), prev = s.rhythm?.[who]?.[id], best = Math.max(prev?.best ?? 0, acc);
  return { ...s, rhythm: { kid: {}, dad: {}, ...s.rhythm, [who]: { ...s.rhythm?.[who], [id]: { best, stars: Math.max(prev?.stars ?? 0, starsForAccuracy(acc)) } } } };
}

/** День в копилку (уникально, не убывает). */
export function addDay(s, dateISO) {
  return s.days.includes(dateISO) ? s : { ...s, days: [...s.days, dateISO] };
}
export const daysWithGuitar = (s) => s.days.length;
export const trainingStars = (s) => Object.values(s.trainings ?? {}).reduce((sum, t) => sum + (t.stars || 0), 0);

/** Кепки за звёзды тренировок: дописывает в rewards заработанные и ещё не выданные. */
export function grantTrainingCaps(s) {
  const total = trainingStars(s);
  const granted = [];
  const rewards = [...s.rewards];
  for (const [need, id, label] of TRAINING_CAPS) {
    if (total >= need && !rewards.includes(id)) { rewards.push(id); granted.push({ id, label }); }
  }
  return { state: granted.length ? { ...s, rewards } : s, granted };
}

export function isTrainingOpen(s, training) {
  return training.unlockAfter == null || Boolean(s.done[training.unlockAfter]) || Boolean(s.settings.unlockAll);
}

function hashStr(str) { // FNV-1a: устойчивый порядок «случайных» на день
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/**
 * До трёх тренировок дня: меньше звёзд → давно не игранные (никогда — первыми) → хеш даты и id.
 * Сыгранные сегодня остаются в наборе первыми, чтобы набор не менялся после игры.
 */
export function trainingOfDay(s, trainings, dateISO) {
  const rank = (t) => {
    const r = s.trainings?.[t.id];
    return { today: r?.last === dateISO ? 0 : 1, stars: r?.stars ?? 0, last: r?.last ?? '', h: hashStr(dateISO + t.id) };
  };
  return trainings.filter((t) => isTrainingOpen(s, t))
    .map((t) => ({ id: t.id, k: rank(t) }))
    .sort((a, b) => a.k.today - b.k.today || a.k.stars - b.k.stars || (a.k.last < b.k.last ? -1 : a.k.last > b.k.last ? 1 : 0) || a.k.h - b.k.h)
    .slice(0, 3).map((x) => x.id);
}

/** Набор дня: если на эту дату уже выбран — тот же, иначе считаем trainingOfDay. Сохраняет вызывающий (saveDayPick). */
export function dayPickFor(s, trainings, dateISO) {
  if (s.dayPick && s.dayPick.date === dateISO) return s.dayPick.ids;
  return trainingOfDay(s, trainings, dateISO);
}
export const saveDayPick = (s, dateISO, ids) => ({ ...s, dayPick: { date: dateISO, ids: [...ids] } });

export const markStringsChecked = (s, dateISO) => ({ ...s, stringsCheckedDay: dateISO });
export const stringsCheckedToday = (s, dateISO) => s.stringsCheckedDay === dateISO;

function cleanRhythm(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [id, r] of Object.entries(raw)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype' || !isObj(r) || !isNum(r.best)) continue;
    out[id] = { best: Math.min(1, Math.max(0, r.best)), stars: clampStars(r.stars) };
  }
  return out;
}

function cleanTrainings(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [id, r] of Object.entries(raw)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype' || !isObj(r)) continue;
    out[id] = {
      stars: clampStars(r.stars),
      best: isNum(r.best) ? Math.min(1, Math.max(0, r.best)) : 0,
      tempo: isNum(r.tempo) && r.tempo > 0 ? r.tempo : 0,
      plays: isNum(r.plays) && r.plays >= 1 ? Math.floor(r.plays) : 1,
      last: typeof r.last === 'string' && DAY.test(r.last) ? r.last : '',
    };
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
    fuel: old ? (s.fuel ?? { sec: 0 }) : { sec: 0 }, // новый урок сжигает бак, повтор — нет
    current: null,
  };
}

/** Знакомые ноты Фёдора ('струна-лад'): открытые струны плюс teachesNotes всех пройденных уроков. lessons — {id: урок}. */
export function knownNotes(s, lessons = {}) {
  const out = new Set(['1-0', '2-0', '3-0', '4-0', '5-0', '6-0']);
  for (const id of Object.keys(s.done ?? {})) for (const sf of lessons[id]?.teachesNotes ?? []) out.add(sf);
  return out;
}

export function isUnlocked(s, lessonId, order) {
  if (s.settings.unlockAll) return true; // папа открыл всё: любой id, даже которого нет в порядке
  if (s.done?.[lessonId]) return true; // пройденный — открыт, даже если перед ним потом вставили новый урок
  const i = order.indexOf(lessonId);
  if (i <= 0) return i === 0;
  return Boolean(s.done[order[i - 1]]);
}

export function nextLesson(s, order) {
  return order.find((id) => !s.done[id]) ?? null;
}

/** Текущий шаг урока; `scores` — оценки пройденных шагов (число 0..1 или null), чтобы звёзды переживали перезагрузку. */
export function setCurrent(s, lessonId, step, scores = [], fp = null) {
  return { ...s, current: { lessonId, step, scores: cleanScores(scores), ...(fp ? { fp } : {}) } };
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
    ? { lessonId: o.current.lessonId, step: o.current.step, scores: cleanScores(o.current.scores), ...(typeof o.current.fp === 'string' ? { fp: o.current.fp } : {}) } : null;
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
    trainings: cleanTrainings(o.trainings),
    skills: cleanSkills(o.skills),
    rhythm: { kid: cleanRhythm(o.rhythm?.kid), dad: cleanRhythm(o.rhythm?.dad) },
    fuel: { sec: isObj(o.fuel) && isNum(o.fuel.sec) ? Math.max(0, o.fuel.sec) : 0 },
    look: cleanLook(o.look, o.rewards),
    care: isObj(o.care) && typeof o.care.day === 'string' && DAY.test(o.care.day) && Array.isArray(o.care.done)
      ? { day: o.care.day, done: o.care.done.filter((x) => typeof x === 'string').slice(0, 10) } : { day: '', done: [] },
    dayPick: isObj(o.dayPick) && typeof o.dayPick.date === 'string' && DAY.test(o.dayPick.date) && Array.isArray(o.dayPick.ids)
      ? { date: o.dayPick.date, ids: o.dayPick.ids.filter((x) => typeof x === 'string').slice(0, 3) } : null,
    stringsCheckedDay: typeof o.stringsCheckedDay === 'string' && DAY.test(o.stringsCheckedDay) ? o.stringsCheckedDay : null,
    settings: {
      unlockAll: typeof st.unlockAll === 'boolean' ? st.unlockAll : e.settings.unlockAll,
      latencyMs: isNum(st.latencyMs) ? Math.min(300, Math.max(0, st.latencyMs)) : e.settings.latencyMs, // как у степпера папы: 0–300 мс
      voiceVolume: isNum(st.voiceVolume) ? st.voiceVolume : e.settings.voiceVolume,
      musicVolume: isNum(st.musicVolume) ? Math.min(1, Math.max(0, st.musicVolume)) : e.settings.musicVolume,
      tempoFactor: st.tempoFactor === 0.8 ? 0.8 : 1,
      fingerLegend: typeof st.fingerLegend === 'boolean' ? st.fingerLegend : true,
      explainTaps: typeof st.explainTaps === 'boolean' ? st.explainTaps : true,
      orchestraSolo: st.orchestraSolo === true, // «Сам» под оркестр (по умолчанию тихий метроном)
      rhythmStrict: st.rhythmStrict === true, // «Ритм построже»: прежние узкие окна по времени
      sessionMin: SESSION_MIN.includes(st.sessionMin) ? st.sessionMin : 15, // через сколько минут предложить отдых (core/session.js)
      headphones: st.headphones === true, // играем в наушниках: эхоподавление и его гейты выключены
      aec: cleanAec(st.aec), // итог последней проверки звука
      measuredLatencyMs: isNum(st.measuredLatencyMs) && st.measuredLatencyMs >= 0 && st.measuredLatencyMs <= 1000 ? st.measuredLatencyMs : null, // измеренная задержка микрофона
      inputId: shortStr(st.inputId), // вход звука, выбранный папой (звуковая карта); null — микрофон по умолчанию
      inputLabel: shortStr(st.inputLabel),
    },
  };
}

/** Облик: кепка — только из полученных наград, вещи — строки по местам. */
function cleanLook(v, rewards) {
  const cap = isObj(v) && typeof v.cap === 'string' && Array.isArray(rewards) && rewards.includes(v.cap) ? v.cap : null, decor = {};
  for (const slot of ['wall', 'floor', 'lamp', 'pal']) if (isObj(v?.decor) && typeof v.decor[slot] === 'string') decor[slot] = v.decor[slot];
  return { cap, decor };
}

const shortStr = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null);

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
