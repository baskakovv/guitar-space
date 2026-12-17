// Длительность занятия: папа выбирает 5, 10 или 15 минут. Чистая логика; предлагает отдых плеер урока между частями урока.
export const SESSION_MIN = [5, 10, 15];
export const REST_GAP_MS = 20 * 60000; // перерыв дольше — это уже новое занятие

/** Занятие идёт: {startMs, lastMs, asked}. Нет занятия, был долгий перерыв или часы перевели назад — начинаем новое. */
export function touchSession(s, nowMs) {
  if (!s || nowMs < s.lastMs || nowMs - s.lastMs > REST_GAP_MS) return { startMs: nowMs, lastMs: nowMs, asked: false };
  return { ...s, lastMs: nowMs };
}

/** Пора ли предложить отдых перед частью урока `to` (до неё была `from`): время вышло, сегодня ещё не спрашивали, впереди не одна прощальная сцена. */
export function restDue(s, { nowMs, limitMin, from, to }) {
  return Boolean(s) && !s.asked && from !== to && to !== 'final' && nowMs - s.startMs >= limitMin * 60000;
}
