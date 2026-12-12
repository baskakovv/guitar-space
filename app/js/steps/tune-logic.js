// Логика тюнера: центы от частоты текущей струны; зелёная зона удерживается holdMs → следующая струна.
import { OPEN_STRINGS, midiToFreq } from '../core/notes.js';

export function createTuneLogic({ strings, holdMs = 1000, okCents = 10, gapMs = 300 }) {
  let i = 0, okSince = null, lastT = -Infinity;
  const freqOf = (s) => midiToFreq(OPEN_STRINGS[s - 1].midi);
  return {
    current: () => (i < strings.length ? strings[i] : null),
    feed({ freq, tMs }) {
      const s = strings[Math.min(i, strings.length - 1)];
      if (i >= strings.length) return { string: s, cents: 0, state: 'ok' };
      const cents = 1200 * Math.log2(freq / freqOf(s));
      const a = Math.abs(cents);
      const state = a <= okCents ? 'ok' : a > 250 ? 'other' : cents < 0 ? 'low' : 'high';
      if (tMs - lastT > gapMs) okSince = null; // зелёная зона должна держаться непрерывно: пауза между звуками сбрасывает отсчёт
      lastT = tMs;
      if (state === 'ok') {
        okSince ??= tMs;
        if (tMs - okSince >= holdMs) { i++; okSince = null; }
      } else okSince = null;
      return { string: s, cents, state };
    },
    /** Выбрать струну вручную (нажали на значок струны). */
    select(string) { const k = strings.indexOf(string); if (k >= 0) { i = k; okSince = null; } },
    /** Начать отсчёт удержания заново (например, когда заговорил Аккордий). */
    resetHold() { okSince = null; },
    skip() { i = strings.length; okSince = null; },
    isDone: () => i >= strings.length,
  };
}
