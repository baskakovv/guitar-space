// Оценка игры: сопоставление атак микрофона с нотами песни.
import { kidPlayed } from './match.js';

/** Окно засчитывания атаки вокруг ноты (мс). Метки «рано / вовремя / поздно» используют то же окно. */
export const WINDOW_MS = 180;

// Цена пары «нота — атака» при выравнивании: верная нота всегда дороже любой горсти «не тех» (одна лишняя верная нота
// важнее), среди равных по счёту выигрывает меньшее суммарное отклонение по времени.
const HIT = 10, WRONG = 1;

/**
 * Пары «нота → атака» без перекрёстов (порядок нот и атак сохраняется), каждая атака — не больше чем одной ноте, |dt| ≤ окна.
 * Выравнивание целиком (как правка текста), а не жадно по одной ноте: пропущенная нота или лишний щипок не сдвигают всё, что после.
 * → match[k] — индекс атаки для ноты k или -1.
 */
function align(events, onsets, { target, windowMs, isHit }) {
  const ei = events.map((_, k) => k).sort((a, b) => events[a].beat - events[b].beat);
  const oi = onsets.map((_, j) => j).sort((a, b) => onsets[a].tMs - onsets[b].tMs);
  const n = ei.length, m = oi.length, W = m + 1;
  const dp = new Float64Array((n + 1) * W), how = new Uint8Array((n + 1) * W); // 1 — нота без атаки, 2 — атака без ноты, 3 — пара
  for (let i = 1; i <= n; i++) {
    const t = target(events[ei[i - 1]]);
    for (let j = 1; j <= m; j++) {
      let best = dp[(i - 1) * W + j], c = 1;
      if (dp[i * W + j - 1] > best) { best = dp[i * W + j - 1]; c = 2; }
      const o = onsets[oi[j - 1]], dt = Math.abs(o.tMs - t);
      if (dt <= windowMs) {
        const near = windowMs > 0 ? dt / windowMs : 0;
        const v = dp[(i - 1) * W + j - 1] + (isHit(o, events[ei[i - 1]]) ? HIT - near : WRONG - near / 2);
        if (v > best) { best = v; c = 3; }
      }
      dp[i * W + j] = best; how[i * W + j] = c;
    }
  }
  const match = new Array(events.length).fill(-1);
  for (let i = n, j = m; i > 0 && j > 0;) {
    const c = how[i * W + j];
    if (c === 3) { match[ei[i - 1]] = oi[j - 1]; i--; j--; } else if (c === 1) i--; else j--;
  }
  return match;
}

export function judgeSong(events, onsets, opts) {
  const { msPerBeat, startMs, windowMs = WINDOW_MS, latencyMs = 0, toleranceCents = 60, strict = false, extraFreeShare = 0.25 } = opts;
  const target = (ev) => startMs + ev.beat * msPerBeat + latencyMs;
  const isHit = (o, ev) => o.freq != null && kidPlayed(o.freq, ev.midis, toleranceCents);
  const match = align(events, onsets, { target, windowMs, isHit });
  const errors = events.map((ev, k) => (match[k] < 0 ? null : onsets[match[k]].tMs - target(ev))); // минус — рано, плюс — поздно
  // атака без высоты (freq null) — не попадание
  // нота с приёмом (молоточек, сдёргивание, подтяжка): услышали — верно, нет — вне оценки (null)
  const results = events.map((ev, k) => { const r = match[k] < 0 ? 'miss' : isHit(onsets[match[k]], ev) ? 'hit' : 'wrong'; return ev.tech && r !== 'hit' ? null : r; });
  const n = results.filter(r => r !== null).length;
  const hits = results.filter(r => r === 'hit').length;
  const wrong = results.filter(r => r === 'wrong').length;
  if (!strict) {
    const accuracy = n ? (hits + 0.5 * wrong) / n : 0;
    return { results, errors, accuracy, stars: starsForAccuracy(accuracy) };
  }
  // строго: не та нота — 0; лишние атаки (ни с одной нотой не сопоставлены) сверх ceil(extraFreeShare·n) — промахи в знаменателе.
  // Мягкий ритм (по умолчанию в приложении) прощает до 2·n: звон струны, повторный щипок, палец на соседней — не ошибка новичка
  const extra = onsets.length - match.filter(j => j >= 0).length;
  const extraOver = Math.max(0, extra - Math.ceil(extraFreeShare * n));
  const accuracy = n ? hits / (n + extraOver) : 0;
  return { results, errors, accuracy, stars: starsForAccuracy(accuracy), extra };
}

/** Звёзды за песню из точности: ≥ 0,85 — три, ≥ 0,6 — две, иначе одна (ноля не бывает). Единственное место порогов. */
export function starsForAccuracy(acc) { return acc >= 0.85 ? 3 : acc >= 0.6 ? 2 : 1; }

/**
 * Задержка микрофона по самому прогону (когда она неизвестна): сдвиг от −60 до +400 мс, при котором больше всего нот слышны верной
 * высотой в узком окне (±80 мс; при равенстве — где отклонения меньше, затем больший сдвиг: задержка устройства не бывает
 * отрицательной), затем медиана отклонений этих нот. Меньше minSamples нот — {ok: false, ms: 0}.
 * → {ms, n, iqr, ok}; iqr — разброс (межквартильный) отклонений, мс.
 */
export function estimateLatency(events, onsets, { startMs, msPerBeat, from = -60, to = 400, stepMs = 10, tightMs = 80, minSamples = 5, toleranceCents = 60 }) {
  const pitched = onsets.filter((o) => o.freq > 0);
  // для каждой ноты — отклонения (мс от ноты без поправки) атак её высоты: высоту проверяем один раз, дальше только арифметика
  const cands = events.map((ev) => {
    const t = startMs + ev.beat * msPerBeat;
    return pitched.filter((o) => kidPlayed(o.freq, ev.midis, toleranceCents)).map((o) => o.tMs - t);
  });
  const offsets = (L) => {
    const out = [];
    for (const list of cands) {
      let best = null;
      for (const d of list) if (Math.abs(d - L) <= tightMs && (best == null || Math.abs(d - L) < Math.abs(best - L))) best = d;
      if (best != null) out.push(best);
    }
    return out;
  };
  let bestL = 0, bestN = 0, bestCost = Infinity;
  for (let L = from; L <= to; L += stepMs) {
    const off = offsets(L);
    const cost = off.reduce((s, x) => s + Math.abs(x - L), 0);
    if (off.length > bestN || (off.length === bestN && off.length > 0 && cost <= bestCost)) { bestN = off.length; bestL = L; bestCost = cost; }
  }
  if (bestN < minSamples) return { ms: 0, n: bestN, iqr: null, ok: false };
  const off = offsets(bestL).sort((a, b) => a - b);
  const q = (p) => off[Math.min(off.length - 1, Math.floor(p * (off.length - 1) + 0.5))];
  const mid = off.length % 2 ? off[(off.length - 1) / 2] : (off[off.length / 2 - 1] + off[off.length / 2]) / 2;
  return { ms: Math.round(mid), n: off.length, iqr: q(0.75) - q(0.25), ok: true };
}
