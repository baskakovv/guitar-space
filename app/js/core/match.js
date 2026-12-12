// Сопоставление частоты с открытыми струнами и ожидаемыми нотами.
import { freqToMidi, OPEN_STRINGS } from './notes.js';

export function matchOpenString(freq, toleranceCents = 70) {
  const m = freqToMidi(freq);
  let best = null;
  for (const s of OPEN_STRINGS) {
    const cents = (m - s.midi) * 100;
    if (Math.abs(cents) <= toleranceCents && (!best || Math.abs(cents) < Math.abs(best.cents))) {
      best = { string: s.string, cents };
    }
  }
  return best;
}

export function judgeExpected(freq, expectedMidis, opts = {}) {
  const { toleranceCents = 60, allowOctave = false } = opts;
  const m = freqToMidi(freq);
  let best = null;
  for (const e of expectedMidis) {
    let diff = m - e;
    if (allowOctave) diff -= 12 * Math.round(diff / 12);
    const cents = diff * 100;
    if (!best || Math.abs(cents) < Math.abs(best.cents)) best = { nearestMidi: e, cents };
  }
  if (!best) return { ok: false, nearestMidi: NaN, cents: NaN };
  return { ok: Math.abs(best.cents) <= toleranceCents, ...best };
}
