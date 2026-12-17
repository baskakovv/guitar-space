// Лёгкие аккорды на трёх тонких струнах: состав, проверка удара и порядок тренировки. Чистые функции; шаг — steps/chord.js.
import { sfToMidi, midiToFreq } from './notes.js';
import { kidPlayed } from './match.js';
import { noteLevel } from './chroma.js';

/** sf — от третьей струны к первой; fingers — каким пальцем левой руки прижать. */
export const EASY_CHORDS = {
  Em: { sf: ['3-0', '2-0', '1-0'], fingers: {}, name: 'ми минор' },
  C: { sf: ['3-0', '2-1', '1-0'], fingers: { '2-1': 1 }, name: 'до мажор' },
  G7: { sf: ['3-0', '2-0', '1-1'], fingers: { '1-1': 1 }, name: 'соль септ' },
  Am: { sf: ['3-2', '2-1', '1-0'], fingers: { '3-2': 2, '2-1': 1 }, name: 'ля минор' },
  G: { sf: ['3-0', '2-0', '1-3'], fingers: { '1-3': 3 }, name: 'соль мажор' },
};
export const isMinor = (name) => /m$/.test(name);
export const OPEN_SHAPE = ['3-0', '2-0', '1-0'];
export const CHORD_PARTS = ['shape', 'strings', 'strum', 'change'];
export const MAX_WRONG = 6;  // столько неверных на одном месте — и идём дальше, без оценки за это место
const STRUMS = 4;            // ударов подряд на один аккорд
const SURE = 1.35;           // во столько раз своя нота громче чужой — уверены
const HEARD = 0.2, SILENT = 0.08; // доля громкости общих струн: нота точно звенит / точно молчит

const shape = (name) => (name === 'open' ? OPEN_SHAPE : EASY_CHORDS[name].sf);
export const chordMidis = (name) => shape(name).map(sfToMidi);

/**
 * Прозвучал ли аккорд chord, а не other (прошлый аккорд или 'open' — пальцы не прижали). frame — кадр микрофона {buf, rate}
 * через ~200 мс после удара; нет кадра — судим по ноте freq. → 'yes' | 'no' | 'unsure'.
 */
export function judgeStrum({ frame = null, freq = null, chord, other }) {
  const mine = chordMidis(chord), his = chordMidis(other), shared = mine.filter((m, i) => his[i] === m);
  if (shared.length === mine.length) return 'yes';
  if (frame) {
    let yes = 0, no = 0;
    mine.forEach((m, i) => {
      if (his[i] === m) return;
      const a = noteLevel(frame, m, shared), b = noteLevel(frame, his[i], shared);
      if (a !== null && b !== null) { if (a > b * SURE) yes++; else if (b > a * SURE) no++; return; }
      // одну из двух нот не измерить (она прячется в обертонах общей струны): решаем по тому, звенит ли другая
      const loud = shared.reduce((s, x) => s + noteLevel(frame, x), 0) / (shared.length || 1), share = (a ?? b ?? 0) / (loud || 1);
      if (share > HEARD) { if (a !== null) yes++; else no++; } else if (share < SILENT) { if (a !== null) no++; else yes++; }
    });
    return yes > no ? 'yes' : no > yes ? 'no' : 'unsure';
  }
  if (!(freq > 0)) return 'unsure';
  const only = (a, b) => a.filter((m, i) => b[i] !== m);
  return kidPlayed(freq, only(mine, his)) ? 'yes' : kidPlayed(freq, only(his, mine)) ? 'no' : 'unsure';
}

const TONAL = 0.028; // доля нот аккорда в громкости кадра: удар по струнам ≥ 0,048, шум и хлопок ≤ 0,018
/** Звенят ли в кадре струны: слышна хоть одна нота аккорда (midis) или открытая струна. Хлопок, стук и шум — нет. */
export function ringsLikeStrings(frame, midis) {
  let sum = 0; for (const v of frame.buf) sum += v * v;
  const loud = Math.sqrt(sum / frame.buf.length) + 1e-6;
  return Math.max(...[...midis, ...chordMidis('open')].map((m) => noteLevel(frame, m))) / loud >= TONAL;
}
const nameOf = (midis) => Object.keys(EASY_CHORDS).find((c) => chordMidis(c).join() === [...midis].sort((a, b) => a - b).join()) ?? null;
/** Удар сразу по нескольким струнам: высоты у него нет, его слушает hearStrum. */
export const isStrum = (ev) => (ev?.midis?.length ?? 0) >= 3;
/**
 * Что прозвучало на месте удара idx: частота ноты аккорда — он и был; частота чужой ноты — пальцы остались на прошлом аккорде;
 * null — это не струны (щелчок, хлопок). Сравниваем с соседним другим аккордом песни, а если он один — с открытыми струнами.
 */
export function hearStrum({ events, idx, frame = null, freq = null }) {
  const mine = [...events[idx].midis].sort((a, b) => a - b), chord = nameOf(mine);
  if (frame && !ringsLikeStrings(frame, mine)) return null;
  if (!chord) return midiToFreq(mine[0]);
  const names = events.map((e) => (isStrum(e) ? nameOf(e.midis) : null)), differs = (c) => c && c !== chord;
  const other = names.slice(0, idx).findLast(differs) ?? names.slice(idx + 1).find(differs) ?? 'open';
  if (judgeStrum({ frame, freq, chord, other }) !== 'no') return midiToFreq(mine[0]);
  return midiToFreq(chordMidis(other).find((m) => !mine.includes(m)));
}

/**
 * createChordDrill({chords, parts, changes}) → {phase(), next(), feed(freq), strum(verdict), skip(), result()}.
 * phase() → {part, chord, sf?, idx, count, other?} | null. Сначала каждый аккорд: форма, струны, удар; потом смена по кругу.
 */
export function createChordDrill({ chords, parts = CHORD_PARTS, changes = 8 }) {
  const plan = [];
  for (const chord of chords) {
    if (parts.includes('shape')) plan.push({ part: 'shape', chord, idx: 0, count: 1 });
    if (parts.includes('strings')) EASY_CHORDS[chord].sf.forEach((sf, idx) => plan.push({ part: 'strings', chord, sf, idx, count: 3 }));
    if (parts.includes('strum')) for (let idx = 0; idx < STRUMS; idx++) plan.push({ part: 'strum', chord, other: 'open', idx, count: STRUMS });
  }
  if (parts.includes('change')) for (let idx = 0; idx < changes; idx++) plan.push({ part: 'change', chord: chords[idx % chords.length], other: chords[(idx + chords.length - 1) % chords.length], idx, count: changes });
  let at = 0, wrong = 0, graded = 0, clean = 0;
  const go = (ok) => { if (plan[at].part !== 'shape') { graded++; if (ok) clean++; } at++; wrong = 0; };
  const answer = (ok) => {
    if (ok) { go(wrong === 0); return { ok: true, moved: true, wrong: 0 }; }
    wrong++; const w = wrong; if (wrong >= MAX_WRONG) { go(false); return { ok: false, moved: true, wrong: w }; }
    return { ok: false, moved: false, wrong: w };
  };
  return {
    phase: () => plan[at] ?? null,
    next() { if (plan[at]?.part === 'shape') go(true); },
    feed: (freq) => answer(kidPlayed(freq, [sfToMidi(plan[at].sf)])),
    strum: (verdict) => answer(verdict !== 'no'),
    /** Закрыть всю текущую часть без оценки (микрофона нет). */
    skip() { const p = plan[at]; while (plan[at] && plan[at].part === p.part && (p.part === 'change' || plan[at].chord === p.chord)) at++; wrong = 0; },
    result: () => (graded ? clean / graded : null),
  };
}
