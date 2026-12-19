// Чистая логика плеера урока: звёзды по оценкам и навигация по шагам.

/** Звёзды за урок по оценкам шагов (null = шаг не оценивается). Всегда 1, 2 или 3. */
export function starsFromScores(scores) {
  const rated = scores.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!rated.length) return 3;
  const avg = rated.reduce((a, b) => a + b, 0) / rated.length;
  return avg >= 0.85 ? 3 : avg >= 0.6 ? 2 : 1;
}

/**
 * Навигация: state {i, n}; события 'done' (шаг пройден), 'back', 'again', 'exit'.
 * Возвращает {i, n, finished, left}. Индекс не выходит за [0, n-1].
 */
export function navigate(state, ev) {
  const { i, n } = state;
  switch (ev) {
    case 'done': return i + 1 >= n ? { i, n, finished: true, left: false } : { i: i + 1, n, finished: false, left: false };
    case 'back': return { i: Math.max(0, i - 1), n, finished: false, left: false };
    case 'again': return { i, n, finished: false, left: false };
    case 'exit': return { i, n, finished: false, left: true };
    default: throw new Error(`Неизвестное событие «${ev}»`);
  }
}

/** Стартовый шаг: целое число в пределах урока, иначе 0. */
export function clampStart(from, n) {
  const k = Number.isInteger(from) ? from : 0;
  return k >= 0 && k < n ? k : 0;
}

export const BLOCK_ICONS = { ritual: '🛸', warmup: '🔧', new: '✨', game: '🎲', song: '🎵', final: '⭐' };
export const BLOCK_NAMES = { ritual: 'Старт', warmup: 'Разминка', new: 'Новое', game: 'Игра', song: 'Песня', final: 'Финал' };

/** Блоки в порядке появления в уроке: [{block, first, last}]. */
export function blockSpans(steps) {
  const out = [];
  steps.forEach((s, i) => {
    const last = out[out.length - 1];
    if (last && last.block === s.block) last.last = i;
    else out.push({ block: s.block, first: i, last: i });
  });
  return out;
}

/** Оценки для продолжения: если сохранённый `current` — это этот урок и этот шаг, берём его scores, иначе пусто. */
export function seedScores(current, lessonId, step) {
  if (!current || current.lessonId !== lessonId || current.step !== step || !Array.isArray(current.scores)) return [];
  return current.scores.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
}

/** Отпечаток позиции: сколько шагов в уроке и кто стоит на этом шаге (id реплики или тип). Урок переписали → отпечаток другой. */
/** Шаги, которые сейчас видны: шаг с after появляется, когда урок after пройден (разминка «Якорь» — после Z11). */
export function visibleSteps(steps, done) {
  return steps.filter((s) => !s.after || Boolean(done?.[s.after]));
}

export function stepFingerprint(steps, i) {
  const st = steps?.[i];
  return `${steps?.length ?? 0}:${st?.prompt?.id ?? st?.id ?? st?.type ?? ''}`;
}

/**
 * Откуда продолжать: {i, scores}. Берём сохранённый шаг только если отпечаток совпал;
 * у сохранения этого урока нет отпечатка (старое) или он не совпал — урок переписан, начинаем с 0 и без оценок.
 */
export function resumeFrom(current, lessonId, fromStep, steps) {
  const i = clampStart(fromStep, steps.length);
  if (i === 0) return { i: 0, scores: seedScores(current, lessonId, 0) };
  if (!current || current.lessonId !== lessonId) return { i, scores: [] }; // нет сохранения этого урока (прямая ссылка, dev): шаг как просили
  if (current.step !== i || current.fp !== stepFingerprint(steps, i)) return { i: 0, scores: [] };
  return { i, scores: seedScores(current, lessonId, i) };
}
