// Темп песни: 100 % — темп песни на уровне. Хранится в ударах в минуту, процент только показывается.
const MIN_BPM = 30, STEP = 5;

/** Пределы 50–120 % от темпа песни; стартовый темп шага всегда внутри. */
export function songTempoRange(full, start = full) {
  return { min: Math.min(start, Math.max(MIN_BPM, Math.round(full * 0.5))), max: Math.max(start, Math.round(full * 1.2)) };
}
/** Кнопки: к ближайшему кратному 5 в сторону dir (−1 | 1), не за предел. */
export function stepTempo(t, dir, { min, max }) {
  const n = dir > 0 ? Math.floor(t / STEP) * STEP + STEP : Math.ceil(t / STEP) * STEP - STEP;
  return Math.min(max, Math.max(min, n));
}
export const tempoPercent = (t, full) => Math.round((t / full) * 100);
/** «♩ = 56 · 80 %»; темп песни не известен — только «♩ = 56». */
export const tempoText = (t, full) => `♩ = ${t}${full > 0 ? ` · ${tempoPercent(t, full)} %` : ''}`;
