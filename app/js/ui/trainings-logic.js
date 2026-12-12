// Тренировки: чистая логика экрана (карточки, тексты, сборка inline-уроков, итог без песни). Без DOM.
import { isTrainingOpen, trainingOfDay, recordTraining, grantTrainingCaps } from '../store/progress.js';
import { starsFromScores } from '../core/lesson-flow.js';

/** «1 день», «2 дня», «5 дней». */
export function daysWord(n) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'день';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'дня';
  return 'дней';
}
/** Бейдж копилки дней на главном экране. */
export const dayBadge = (n) => `🔥 ${n} ${daysWord(n)} с гитарой`;

/** id урока для людей: латинские K, Z → русские К, З («K4» → «К4»). */
export const lessonLabel = (id) => String(id).replace(/K/g, 'К').replace(/Z/g, 'З');
export const lockText = (unlockAfter) => `🔒 после ${lessonLabel(unlockAfter)}`;
/** Рекорд: «92 % · ♩ = 60»; пока не играли — пустая строка. */
export function recordText(rec) {
  if (!rec || !(rec.plays > 0)) return '';
  const pct = `${Math.round((rec.best || 0) * 100)} %`;
  return rec.tempo > 0 ? `${pct} · ♩ = ${rec.tempo}` : pct;
}
export const starsLine = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);

/** Карточки: [{id, title, icon, open, stars, starsText, record, lock, canRecord, minutes}]. */
export function trainingCards(state, trainings) {
  return trainings.map((t) => {
    const rec = state.trainings?.[t.id];
    const open = isTrainingOpen(state, t);
    const stars = rec?.stars ?? 0;
    return {
      id: t.id, title: t.title, icon: t.icon, minutes: t.minutes, open, stars, starsText: starsLine(stars),
      record: recordText(rec), lock: open ? '' : lockText(t.unlockAfter), canRecord: open && stars >= 3,
    };
  });
}

const tag = (steps, id) => steps.map((s) => ({ ...s, _training: id }));

/** Одна тренировка → аргументы inline-урока для showScreen('lesson', …). */
export function trainingParams(t) {
  const id = `T-${t.id}`;
  return { lessonId: id, inline: { id, steps: tag(t.steps, t.id) }, training: t.id, back: 'trainings' };
}

/** «⭐ Тренировка дня»: шаги трёх тренировок подряд; у каждого шага свой `_training`. null — открытых нет. */
export function dayParams(state, trainings, dateISO) {
  const ids = trainingOfDay(state, trainings, dateISO);
  if (!ids.length) return null;
  const steps = ids.flatMap((id) => tag(trainings.find((t) => t.id === id).steps, id));
  return { lessonId: 'T-day', inline: { id: 'T-day', steps }, day: ids, back: 'trainings' };
}

/** «🎙 Записать»: один шаг record (35 с) с репликой C-train-record. */
export function recordParams(t, line) {
  const id = `T-${t.id}-rec`;
  const step = { type: 'record', block: 'song', title: t.title, seconds: 35, prompt: line };
  return { lessonId: id, inline: { id, steps: [step] }, back: 'trainings' };
}

/**
 * Итог пройденного inline: песенный шаг сам пишет результат (recordTraining), поэтому здесь — только то,
 * что осталось без записи: тренировка, у которой `plays` не выросло с начала прогона (до), получает 1–3★ по оценкам её шагов.
 * Так день ложится в копилку, а двойного счёта нет. → {state, granted}
 */
export function settleTrainings(state, { ids, steps, scores, playsBefore, dateISO }) {
  let s = state;
  for (const id of ids) {
    if ((s.trainings?.[id]?.plays ?? 0) > (playsBefore[id] ?? 0)) continue;
    const mine = scores.filter((_, i) => steps[i]?._training === id);
    const rated = mine.filter((v) => typeof v === 'number');
    const accuracy = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 0;
    s = recordTraining(s, id, { stars: starsFromScores(mine), accuracy, tempo: 0, dateISO }).state;
  }
  const g = grantTrainingCaps(s);
  return { state: g.state, granted: g.granted };
}
