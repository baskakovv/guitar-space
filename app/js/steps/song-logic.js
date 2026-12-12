// Чистая логика шага «песня»: метки времени, ждущий режим, повтор кусочка, советы по темпу, рекорд, пальцы, расписание звуков.
import { WINDOW_MS } from '../core/judge.js';
import { judgeExpected } from '../core/match.js';
import { suggest, slower } from '../core/tempo.js';
import { parseSF, freqToMidi } from '../core/notes.js';
import { fingerFor, defaultFingerMap } from '../ui/visuals/geometry.js';

// ---------- рано / вовремя / поздно ----------
/** Ошибка errMs = момент атаки − момент ноты (минус — рано). Окно то же, что у judgeSong; «вовремя» — внутри трети окна. */
export function classifyTiming(errMs, windowMs = WINDOW_MS) {
  if (!Number.isFinite(errMs) || Math.abs(errMs) > windowMs) return null;
  if (Math.abs(errMs) <= windowMs / 3) return 'ok';
  return errMs < 0 ? 'early' : 'late';
}

/** Ближайшая ещё не занятая нота в окне вокруг атаки → {idx, errMs} или null (как жадный разбор judgeSong). */
export function matchOnset({ events, used, tMs, startMs, msPerBeat, latencyMs = 0, windowMs = WINDOW_MS }) {
  let best = null;
  events.forEach((ev, i) => {
    if (used.has(i)) return;
    const err = tMs - (startMs + ev.beat * msPerBeat + latencyMs);
    if (Math.abs(err) <= windowMs && (!best || Math.abs(err) < Math.abs(best.errMs))) best = { idx: i, errMs: err };
  });
  return best;
}

/** Верна ли высота атаки для ноты (как в judgeSong: ±60 центов, без октавы). */
export const pitchOk = (freq, ev) => freq != null && freq > 0 && judgeExpected(freq, ev.midis, { toleranceCents: 60, allowOctave: false }).ok;

// ---------- ждущий режим ----------
/** Ждёт нужную струну на каждой ноте; тайминга и оценки нет. */
export function createWaitLogic(events) {
  let i = 0, hits = 0, wrong = 0;
  return {
    index: () => i,
    expected: () => events[i] ?? null,
    beat: () => (events[Math.min(i, events.length - 1)]?.beat ?? 0),
    feed(freq) {
      const ev = events[i];
      if (!ev || !(freq > 0)) return { kind: 'ignored', idx: i };
      if (pitchOk(freq, ev)) { const idx = i++; hits++; return { kind: 'hit', idx }; }
      wrong++;
      return { kind: 'wrong', idx: i };
    },
    isHit: (k) => k < i,
    isDone: () => i >= events.length,
    stats: () => ({ hits, wrong }),
  };
}

// ---------- повтор кусочка ----------
/** Тап по номерам тактов: первый — один такт, второй — диапазон, тап по выбранному одному — снять, иначе новый выбор. */
export function toggleLoopBar(sel, i, n) {
  if (!Number.isInteger(i) || i < 0 || i >= n) return null;
  if (!sel) return [i, i];
  const [a, b] = sel;
  if (a === b) return i === a ? null : [Math.min(a, i), Math.max(a, i)];
  return [i, i];
}
/** Параметры timeline() для круга pass: те же такты; счёт — на первом круге и там, где есть затакт (он живёт внутри счёта). */
export function loopPass(pass, range, song) {
  if (!range) return { countInBars: 1 };
  const withPickup = Boolean(song?.pickup) && range[0] === 0;
  return { bars: [range[0], range[1]], countInBars: pass === 0 || withPickup ? 1 : 0 };
}

// ---------- темп ----------
/** Совет по итогам прогона: suggest получает base, иначе «вернуться» не сработает никогда. */
export function tempoAdvice({ accuracy, tempo, base }) {
  const action = suggest(accuracy, tempo, base);
  if (action === 'slower') return { action, tempo: slower(tempo), line: 'tempoSlower' };
  if (action === 'back') return { action, tempo: base, line: 'tempoBack' };
  return { action: null, tempo, line: null };
}

// ---------- рекорд ----------
export function bestRecord(prev, { accuracy, tempo }) {
  if (prev && (prev.accuracy > accuracy || (prev.accuracy === accuracy && prev.tempo >= tempo))) return prev;
  return { accuracy, tempo, stars: accuracy >= 0.85 ? 3 : accuracy >= 0.6 ? 2 : 1 };
}

// ---------- пальцы и подписи ----------
const stringOf = (e) => parseSF(e.sf[0]).string;
/** Карта пальцев по струнам. Только открытые «в/н» (1-я и 3-я) → {3:'p', 1:'im'}; иначе по струне, как в R3. */
export const defaultFinger = defaultFingerMap; // одна карта пальцев для песни и для дорожки (geometry.js)
/** Подписи кружков дорожки у песен: номер лада с пальцами (стандарт табулатуры + подсказки поверх). */
export const SONG_LABELS = 'fingers';
/** Палец на каждой ноте партии (im чередуется непрерывно по всем нотам струны). */
export function songFingers(events, spec) { return fingerFor(spec, events.map(stringOf), 1); }
// ---------- расписание звуков ----------
const GAIN = { melody: 0.22, bass: 0.28, pad: 0.1 };
/**
 * Что играет приложение: оркестр (клики, мелодия, бас, пэд), при kidPlays — ещё партия ребёнка (щипок),
 * при double — удвоение партии колокольчиком на октаву выше. Ждущий режим молчит целиком.
 * → [{beat, kind:'click'|'pluck'|'bell', midi, dur, gain, accent}] — всё уйдёт через synth и транспорт.
 */
export function scheduleItems({ orch = [], events = [], kidPlays = false, double = false, wait = false, silent = false }) {
  if (wait) return [];
  const out = [];
  for (const o of orch) {
    if (silent && o.voice !== 'click') continue; // «Сам» без оркестра: слышен только тихий метроном
    if (o.voice === 'click') out.push({ beat: o.beat, kind: 'click', midi: 0, dur: 0.1, gain: 0.2, accent: Boolean(o.accent) });
    else out.push({ beat: o.beat, kind: 'pluck', midi: o.midi, dur: Math.min(o.durBeats, 1.5), gain: GAIN[o.voice] ?? 0.2, accent: false });
  }
  for (const e of events) for (const m of e.midis) {
    if (kidPlays) out.push({ beat: e.beat, kind: 'pluck', midi: m, dur: e.durBeats, gain: 0.3, accent: false });
    if (double) out.push({ beat: e.beat, kind: 'bell', midi: m + 12, dur: Math.max(0.5, e.durBeats), gain: 0.22, accent: false });
  }
  return out.sort((a, b) => a.beat - b.beat);
}

/** Сколько тактов в форме песни на уровне. */
export function formLength(song, level) {
  const f = song.form;
  if (Array.isArray(f)) return f.length;
  if (f && Array.isArray(f[level])) return f[level].length;
  return song.bars[level].length;
}

/** Рекорд ведётся только за песню целиком (куски тактов — тренировка). */
export function isFullSong(song, level, bars) {
  return !bars || (bars[0] === 0 && bars[1] >= formLength(song, level) - 1);
}
/** Номер такта (как на чипах «Такты») для первого такта после счёта на дорожке. Затакт — «0». */
export function firstBarNo(song, bars) {
  const from = bars ? bars[0] : 0;
  const f0 = song.pickup && from === 0 ? 1 : from;
  return song.pickup ? f0 : f0 + 1;
}
/** Режим по умолчанию: «Вместе», пока по песне и уровню нет рекорда; step.double (true/false) перекрывает. */
export function defaultTogether({ record, double } = {}) {
  if (typeof double === 'boolean') return double;
  return !record;
}

// ---------- защита от утечки: оркестр и колокольчик не считаются игрой ребёнка ----------
/** Звуки приложения, которые могут утечь в микрофон: [{tSec, midi}] (щипки оркестра и колокольчик, без щелчков). */
export function leakItems(items, startMs, msPerBeat) {
  return items.filter(i => i.kind !== 'click' && i.midi > 0).map(i => ({ tSec: (startMs + i.beat * msPerBeat) / 1000, midi: i.midi }));
}
/**
 * Отбрасывает атаку, если её высота (округлённый MIDI) в пределах ±semis полутона от звука приложения и она в пределах
 * ±windowMs от него, кроме случая, когда она так же близка к ноте, которую ребёнок должен играть в этот момент.
 * onsets [{tMs, freq}], leaks [{tSec, midi}], expected [{tSec, midis}] → onsets без утечек. Атаки без высоты не трогаем.
 * Колокольчик лежит ровно на +12 над партией: его высота — утечка, а собственная нота ребёнка (−12) остаётся.
 */
export function dropLeaks(onsets, leaks, expected, { windowMs = WINDOW_MS, semis = 1 } = {}) {
  const w = windowMs / 1000;
  return onsets.filter(o => {
    if (!(o.freq > 0)) return true;
    const m = Math.round(freqToMidi(o.freq)), t = o.tMs / 1000;
    if (!leaks.some(l => Math.abs(t - l.tSec) <= w && Math.abs(m - l.midi) <= semis)) return true;
    return expected.some(e => Math.abs(t - e.tSec) <= w && e.midis.some(x => Math.abs(m - x) <= semis));
  });
}

/** Атака годится для засчитывания только с высотой: щелчок метронома безвысотный и в счёт не идёт никогда. */
export function isScorableOnset(ev) { return Boolean(ev) && ev.freq > 0; }

/**
 * Итог прогона → прогресс. Рекорд пишется только за «Сам» с оценкой микрофона (verdict) по песне целиком;
 * «Вместе», куски тактов и прогон без микрофона ничего не пишут. record — recordSong из store (передаётся снаружи, модуль остаётся чистым).
 */
export function applySongResult(state, { songId, level, solo, fullSong, verdict, tempo }, record) {
  if (!solo || !fullSong || !verdict) return state;
  return record(state, songId, level, { accuracy: verdict.accuracy, tempo });
}

/**
 * Полный проход «Жду» — это тоже практика: считается как прогон, и если прогонов набралось на repeats, «Дальше» открывается.
 * Режим ожидания после прохода снимается (leaveWait), чтобы следующая «Играть» была «Вместе»/«Сам», как обещает реплика. Звёзд и рекорда нет.
 */
export function afterWaitPass(out, runs, repeats) {
  if (out !== 'done') return { runs, showNext: false, leaveWait: false };
  const n = runs + 1;
  return { runs: n, showNext: n >= repeats, leaveWait: true };
}

/** Карточка «звёзды появятся с микрофоном» после «Сам» без микрофона: на последнем прогоне «Дальше» урока показываем сразу, до ожидания выбора. */
export function noStarsPlan(runs, repeats) { return { more: runs < repeats, showNext: runs >= repeats }; }
