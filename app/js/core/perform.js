// Выступление: чистая логика порога, лесенки темпа, отсчёта и задержки микрофона.

export const LADDER_MIN = 40;
const round5 = (x) => Math.round(x / 5) * 5;

/** Лесенка темпа: [60 %, 80 %, 100 %] цели, шаг 5, не ниже LADDER_MIN, по возрастанию, без повторов. */
export function tempoLadder(target) {
  const rungs = [0.6, 0.8, 1].map((k) => (k === 1 ? target : Math.max(LADDER_MIN, round5(k * target))));
  return [...new Set(rungs)].sort((a, b) => a - b);
}

/** Порог «Дальше»: не меньше двух звёзд при темпе не ниже LADDER_MIN. */
export function passesGate(stars, tempo) { return stars >= 2 && tempo >= LADDER_MIN; }

/** Отсчёт перед игрой: два такта (2/4 — четыре, чтобы счёта хватило вступить); id слов счёта по кругу 1..4. */
export function countIn(beatsPerBar) {
  const bars = beatsPerBar === 2 ? 4 : 2;
  const n = bars * beatsPerBar;
  const cycle = beatsPerBar <= 4 ? beatsPerBar : 4;
  return { bars, ids: Array.from({ length: n }, (_, i) => `C-count-${(i % cycle) + 1}`) };
}

/** Сколько раз сыграть короткий кусок в одном выступлении, чтобы набралось не меньше `min` нот. */
export function loopsForMinNotes(n, min = 10, max = 3) {
  return n >= min ? 1 : Math.min(max, Math.ceil(min / n));
}

/** После трёх провалов подряд Аккордий советует: помедленнее или порепетировать. */
export function failAdvice(failStreak) { return failStreak >= 3 ? 'slow-or-rehearse' : null; }

/**
 * Задержка микрофона для judgeSong. Приоритет: ручная (папа) → эхоподавитель (+30 мс на буфер) → измеренная → неизвестна.
 * Пока `known: false`, выступление использует широкое окно (400 мс).
 */
export function resolveLatencyMs({ manualMs, aecDelayMs, aecConverged, measuredMs } = {}) {
  if (manualMs > 0) return { ms: manualMs, known: true };
  if (aecConverged && Number.isFinite(aecDelayMs)) return { ms: aecDelayMs + 30, known: true };
  if (Number.isFinite(measuredMs)) return { ms: measuredMs, known: true };
  return { ms: 0, known: false };
}
