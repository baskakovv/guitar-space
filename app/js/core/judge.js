// Оценка игры: сопоставление атак микрофона с нотами песни.
import { judgeExpected } from './match.js';

export function judgeSong(events, onsets, opts) {
  const { msPerBeat, startMs, windowMs = 180, latencyMs = 0, toleranceCents = 60 } = opts;
  const used = new Array(onsets.length).fill(false);
  const results = events.map(ev => {
    const target = startMs + ev.beat * msPerBeat + latencyMs;
    let best = -1, bestDt = Infinity;
    onsets.forEach((o, i) => {
      if (used[i]) return;
      const dt = Math.abs(o.tMs - target);
      if (dt <= windowMs && dt < bestDt) { best = i; bestDt = dt; }
    });
    if (best < 0) return 'miss';
    used[best] = true;
    const { freq } = onsets[best];
    if (freq == null) return 'wrong'; // атака без высоты — не попадание
    return judgeExpected(freq, ev.midis, { toleranceCents, allowOctave: false }).ok ? 'hit' : 'wrong';
  });
  const n = results.length;
  const hits = results.filter(r => r === 'hit').length;
  const wrong = results.filter(r => r === 'wrong').length;
  const accuracy = n ? (hits + 0.5 * wrong) / n : 0;
  const stars = accuracy >= 0.85 ? 3 : accuracy >= 0.6 ? 2 : 1;
  return { results, accuracy, stars };
}
