// Партии музыкантов: что играют барабаны, контрабас, скрипка и клавиши в песне. Сочиняются из аккордов и стиля, чистые функции.
// Главное правило: никто не звучит в регистре ребёнка ±1 полутон, иначе микрофон спутает оркестр с гитарой.
import { layout, kidRange, formLengthOf } from './song.js';
import { STYLES, bandStyle, chordTones } from './harmony.js';

export { STYLES, bandStyle, chordTones };
export const MUSICIANS = ['drums', 'bass', 'violin', 'keys'];
/** Удары, которые звенят как нота (измерено по записям): микрофон может принять их за гитару, поэтому их высота известна защите. */
export const RING = { triangle: 77, block: 78 };
/** Громкость: все тише партии ребёнка (измерено рендером). tune — скрипка, когда она ведёт мелодию. */
export const GAIN = { kick: 0.34, snare: 0.2, hat: 0.07, tamb: 0.12, shaker: 0.08, triangle: 0.1, crash: 0.22, bass: 0.42, keys: 0.22, violin: 0.15, tune: 0.2 };

/** Спасённые музыканты: планета с полем musician пройдена целиком. */
export const musiciansOf = (state, planets) => planets.planets.filter((p) => p.musician && p.lessons.every((id) => state.done?.[id])).map((p) => p.musician);

/** Рисунок барабанов на один такт: [[доля, удар], …]. */
function drumBar(style, n, barNo) {
  const out = [], half = Array.from({ length: n * 2 }, (_, i) => i / 2);
  if (style === 'lullaby') { if (barNo % 2 === 0) out.push([0, 'triangle']); for (let b = 0; b < n; b++) out.push([b, 'shaker']); return out; }
  if (style === 'waltz') { out.push([0, 'kick']); for (let b = 1; b < n; b++) out.push([b, 'tamb']); for (let b = 0; b < n; b++) out.push([b, 'hat']); return out; }
  for (let b = 0; b < n; b++) out.push([b, b % 2 ? 'snare' : 'kick']);
  for (const b of half) out.push([b, 'hat']);
  if (style === 'dance') for (const b of half) if (b % 1) out.push([b, 'tamb']);
  return out;
}

/** Ноты аккорда вверх от base: каждый звук — самый низкий из подходящих. */
const voicing = (tones, base) => tones.slice(0, 3).map((pc) => base + ((pc - base) % 12 + 12) % 12).sort((a, b) => a - b);

/** Бас: звук pc как можно выше, но ниже регистра ребёнка; не помещается — null. */
function bassNote(pc, top) { for (let m = Math.min(50, top); m >= 28; m--) if (m % 12 === pc) return m; return null; }

/**
 * bandParts(song, level, opts как у timeline, musicians) → [{beat, durBeats, inst, midi | hit, gain}] по порядку долей.
 * Затакт и счёт — без музыкантов. Такт без аккорда — только барабаны. Целая песня кончается общим ударом и долгой нотой.
 */
export function bandParts(song, level, opts = {}, musicians = []) {
  if (!musicians.length || (song.kind === 'etude' && !song.band)) return [];
  const { placed } = layout(song, level, opts), style = bandStyle(song), [lo, hi] = kidRange(song, level);
  const has = (i) => musicians.includes(i), out = [], whole = !opts.bars && formLengthOf(song, level) > 2;
  const add = (inst, beat, durBeats, what, gain) => out.push({ beat, durBeats, inst, ...(inst === 'drums' ? { hit: what } : { midi: what }), gain });
  const high = Math.max(60, hi + 2); // ниже этой ноты клавиши и скрипка не спускаются
  let violin = Math.max(76, high + 4), barNo = 0;

  for (const p of placed) {
    if (p.pickup) continue;
    const last = whole && p === placed.at(-1), n = p.len, names = String(song.chords?.[p.bar] ?? '').split(/\s+/).filter(Boolean);
    if (has('drums')) {
      if (last) for (const hit of style === 'lullaby' ? ['triangle'] : ['kick', 'crash']) add('drums', p.start, n, hit, GAIN[hit]);
      else for (const [b, hit] of drumBar(style, n, barNo)) if (b < n) add('drums', p.start + b, Math.min(0.5, n - b), hit, GAIN[hit] * (b === 0 ? 1 : 0.85));
    }
    barNo++;
    names.forEach((name, k) => {
      const tones = chordTones(name), len = n / names.length, from = p.start + k * len;
      const chord = voicing(tones, high), root = bassNote(tones[0], lo - 2), fifth = bassNote(tones[2], lo - 2);
      if (has('bass') && root !== null) {
        if (last || len < 2 || style === 'waltz' || style === 'lullaby') add('bass', from, last ? len : Math.min(len, style === 'waltz' ? 1.5 : len), root, GAIN.bass);
        else for (let b = 0; b < len; b += len >= 4 ? 2 : 1) add('bass', from + b, len >= 4 ? 1.5 : 0.9, b === 0 || fifth === null ? root : fifth, GAIN.bass * (b === 0 ? 1 : 0.8));
      }
      if (has('keys')) {
        const stab = (b, d) => chord.forEach((m) => add('keys', from + b, d, m, GAIN.keys));
        if (last) stab(0, len);
        else if (style === 'lullaby') for (let b = 0; b < len; b++) add('keys', from + b, Math.min(1.5, len - b), chord[[0, 2, 1, 2][b % 4]], GAIN.keys);
        else if (style === 'dance') for (let b = 0.5; b < len; b++) stab(b, 0.4);
        else if (len < 2) stab(0.5, 0.45);
        else for (let b = 1; b < len; b += style === 'waltz' ? 1 : 2) stab(b, 0.8);
      }
      if (has('violin')) { // голос ведёт плавно: ближайший к прошлому звук аккорда
        let best = null;
        for (let m = Math.max(high, 67); m <= 93; m++) if (tones.includes(m % 12) && (best === null || Math.abs(m - violin) < Math.abs(best - violin))) best = m;
        if (best !== null) { violin = best; add('violin', from, len, best, GAIN.violin * (style === 'lullaby' ? 0.8 : 1)); }
      }
    });
  }
  return out.sort((a, b) => a.beat - b.beat);
}
