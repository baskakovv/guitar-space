// Темп: ступени, базовый темп шага, папина настройка «Песни помедленнее», подсказки «медленнее / вернуться».
export const TEMPO_STEPS = [40, 50, 60, 70, 80, 90];
const LEVEL_TEMPO = { green: 60, yellow: 70, red: 80 };
const MIN = TEMPO_STEPS[0];
const MAX = TEMPO_STEPS[TEMPO_STEPS.length - 1];

/** Ступень ниже t (не ниже 40). */
export function slower(t) {
  for (let i = TEMPO_STEPS.length - 1; i >= 0; i--) if (TEMPO_STEPS[i] < t) return TEMPO_STEPS[i];
  return MIN;
}
/** Ступень выше t (не выше 90). */
export function faster(t) {
  for (const s of TEMPO_STEPS) if (s > t) return s;
  return MAX;
}
const nearest = (t) => TEMPO_STEPS.reduce((b, s) => (Math.abs(s - t) < Math.abs(b - t) ? s : b), MIN);

/** step.tempo ?? темп песни для уровня ?? 🟢60 🟡70 🔴80. */
export function baseTempo(step, song, level) {
  return step?.tempo ?? song?.tempo?.[level] ?? LEVEL_TEMPO[level] ?? 60;
}
/** Темп с учётом `settings.tempoFactor` (0.8 или 1), округлён к ближайшей ступени. */
export function effectiveTempo(base, settings) {
  const f = settings?.tempoFactor === 0.8 ? 0.8 : 1;
  return f === 1 ? base : nearest(base * f);
}
/** 'slower' — точность < 0.6 и темп > 40; 'back' — точность ≥ 0.85 и темп ниже базового; иначе null. */
export function suggest(accuracy, tempo, base = tempo) {
  if (accuracy < 0.6 && tempo > MIN) return 'slower';
  if (accuracy >= 0.85 && tempo < base) return 'back';
  return null;
}

/** Стартовый темп шага (Смотри, Вместе, эхо, пульс) с папиной настройкой `settings.tempoFactor`. Выбор ребёнка 🐢/🐇 потом не ограничивается. */
export function startTempo(base, settings) { return effectiveTempo(base, settings); }
