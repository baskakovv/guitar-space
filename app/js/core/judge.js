// Оценка игры: сопоставление атак микрофона с нотами песни.
import { kidPlayed } from './match.js';

/** Окно засчитывания атаки вокруг ноты (мс). Метки «рано / вовремя / поздно» используют то же окно. */
export const WINDOW_MS = 180;

export function judgeSong(events, onsets, opts) {
  const { msPerBeat, startMs, windowMs = WINDOW_MS, latencyMs = 0, toleranceCents = 60, strict = false } = opts;
  const used = new Array(onsets.length).fill(false);
  const errors = [];
  const results = events.map((ev, k) => {
    errors[k] = null;
    const target = startMs + ev.beat * msPerBeat + latencyMs;
    let best = -1, bestDt = Infinity;
    onsets.forEach((o, i) => {
      if (used[i]) return;
      const dt = Math.abs(o.tMs - target);
      if (dt <= windowMs && dt < bestDt) { best = i; bestDt = dt; }
    });
    if (best < 0) return 'miss';
    used[best] = true;
    errors[k] = onsets[best].tMs - target; // минус — рано, плюс — поздно
    const { freq } = onsets[best];
    if (freq == null) return 'wrong'; // атака без высоты — не попадание
    return kidPlayed(freq, ev.midis, toleranceCents) ? 'hit' : 'wrong';
  });
  const n = results.length;
  const hits = results.filter(r => r === 'hit').length;
  const wrong = results.filter(r => r === 'wrong').length;
  if (!strict) {
    const accuracy = n ? (hits + 0.5 * wrong) / n : 0;
    return { results, errors, accuracy, stars: starsForAccuracy(accuracy) };
  }
  // строго: не та нота — 0; лишние атаки (ни с одной нотой не сопоставлены) сверх ceil(0,25·n) — промахи в знаменателе
  const extra = used.filter(u => !u).length;
  const extraOver = Math.max(0, extra - Math.ceil(0.25 * n));
  const accuracy = n ? hits / (n + extraOver) : 0;
  return { results, errors, accuracy, stars: starsForAccuracy(accuracy), extra };
}

/** Звёзды за песню из точности: ≥ 0,85 — три, ≥ 0,6 — две, иначе одна (ноля не бывает). Единственное место порогов. */
export function starsForAccuracy(acc) { return acc >= 0.85 ? 3 : acc >= 0.6 ? 2 : 1; }
