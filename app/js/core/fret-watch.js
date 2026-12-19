// Сторожа левой руки (чистые функции): «глухо — прижми ближе к полоске» и «палец соскочил?».
// Микрофон не видит пальцы, но слышит: ладовая нота затухла слишком быстро (палец далеко от полоски или слабо)
// и вместо ладовой ноты прозвучала открытая струна (палец не прижал / соскочил).
import { parseSF, sfToMidi } from './notes.js';

/**
 * createDullWatch({shortMs, lostMs, silentMs, quietMs}) → {pluck(tMs, fretted), note(midi|null, tMs) → 'dull'|null}.
 * pluck — щипок; оценивается только ладовая нота (fretted). note — каждый кадр микрофона: высота или null.
 * 'dull': высота звучала меньше shortMs и пропала на lostMs, или после щипка silentMs не было высоты.
 * Новый щипок отменяет незаконченную оценку (быстрая игра — не глухо). После 'dull' молчит quietMs.
 */
export function createDullWatch({ shortMs = 250, lostMs = 80, silentMs = 300, quietMs = 20000 } = {}) {
  let ev = null, lastFired = -Infinity;
  function fire(tMs) {
    ev = null;
    if (tMs - lastFired < quietMs) return null;
    lastFired = tMs;
    return 'dull';
  }
  return {
    pluck(tMs, fretted) { ev = fretted ? { t0: tMs, first: null, last: null } : null; },
    note(midi, tMs) {
      if (!ev) return null;
      if (midi != null) {
        ev.first ??= tMs;
        ev.last = tMs;
        if (ev.last - ev.first >= shortMs) ev = null; // звенит долго — всё хорошо
        return null;
      }
      if (ev.first == null) return tMs - ev.t0 >= silentMs ? fire(tMs) : null;
      if (tMs - ev.last < lostMs) return null;
      return ev.last - ev.first < shortMs ? fire(tMs) : (ev = null);
    },
  };
}

/** Та же нота: точно или октавой выше/ниже. */
const same = (a, b) => a === b || Math.abs(a - b) === 12;

/**
 * slipOf(ожидаемая 'струна-лад', услышанная midi) → {finger, fret, string} | null:
 * ждали ладовую ноту, а прозвучала открытая струна этой струны. Палец — как leftFingerFor: номер лада, не больше 4.
 */
export function slipOf(expectedSf, heardMidi) {
  if (heardMidi == null || !expectedSf) return null;
  const { string, fret } = parseSF(expectedSf);
  if (!(fret > 0) || !same(heardMidi, sfToMidi(`${string}-0`))) return null;
  return { finger: Math.min(4, fret), fret, string };
}
