// Тренировки: чистая логика экрана (карточки, тексты, сборка inline-уроков, итог без песни). Без DOM.
import { isTrainingOpen, dayPickFor, saveDayPick, recordTraining, grantTrainingCaps } from '../store/progress.js';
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
  const ids = dayPickFor(state, trainings, dateISO);
  if (!ids.length) return null;
  const steps = ids.flatMap((id) => tag(trainings.find((t) => t.id === id).steps, id));
  return { lessonId: 'T-day', inline: { id: 'T-day', steps }, day: ids, back: 'trainings' };
}

/** Закрепить набор дня в прогрессе (один раз за дату): дальше он не меняется, сколько бы тренировок ни сыграли. */
export function pinDay(app, trainings) {
  const dateISO = app.today();
  const s = app.progress.get();
  if (s.dayPick?.date === dateISO) return;
  const ids = dayPickFor(s, trainings, dateISO);
  if (ids.length) app.progress.update((st) => saveDayPick(st, dateISO, ids));
}

/** «🎙 Записать»: один шаг record (35 с) с репликой C-train-record. */
export function recordParams(t, line) {
  const id = `T-${t.id}-rec`;
  const step = { type: 'record', block: 'song', title: t.title, seconds: 35, prompt: line };
  return { lessonId: id, inline: { id, steps: [step] }, back: 'trainings' };
}

/**
 * Итог пройденного inline без песни. Песенный шаг сам пишет результат (recordTraining), поэтому здесь —
 * только тренировки без шагов `song`, и только по настоящим оценкам шагов (числа). Нет ни одной оценки
 * (микрофон выключен, пропуск папой, упавший шаг, «Дальше» без игры) — не пишем ничего: ни звёзд, ни дня.
 * Уже записанные за этот прогон (plays вырос) не трогаем. → {state, granted}
 */
export function settleTrainings(state, { ids, steps, scores, playsBefore, dateISO }) {
  let s = state;
  for (const id of ids) {
    if ((s.trainings?.[id]?.plays ?? 0) > (playsBefore[id] ?? 0)) continue;
    if (steps.some((st) => st._training === id && st.type === 'song')) continue;
    const mine = scores.filter((_, i) => steps[i]?._training === id);
    const rated = mine.filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (!rated.length) continue;
    const accuracy = rated.reduce((a, b) => a + b, 0) / rated.length;
    s = recordTraining(s, id, { stars: starsFromScores(rated), accuracy, tempo: 0, dateISO }).state;
  }
  const g = grantTrainingCaps(s);
  return { state: g.state, granted: g.granted };
}

/**
 * Что делать после inline-прогона на экране тренировок: записать итог (если дошли до конца) и сказать, что показать.
 * → {dayDone, capNew}. Вызывается из lesson-player: inlineScreen.
 */
export function afterTrainingRun(app, params, res, playsBefore) {
  const ids = params.day ?? (params.training ? [params.training] : []);
  let granted = [];
  if (res.finished && ids.length) {
    const r = settleTrainings(app.progress.get(), { ids, steps: params.inline.steps, scores: res.scores, playsBefore, dateISO: app.today() });
    app.progress.update(() => r.state);
    granted = r.granted;
  }
  // «день пройден» (звон, C-train-dayDone) — только если хоть одна тренировка набора дала настоящую оценку (plays вырос)
  const played = ids.some((id) => (app.progress.get().trainings?.[id]?.plays ?? 0) > (playsBefore[id] ?? 0));
  return { dayDone: Boolean(res.finished && params.day && played), capNew: granted.length > 0 };
}

/** Полка кепок: кепки планет + заработанные за тренировки (подпись из TRAINING_CAPS, не сырой id). */
export function shelfCaps(planetCaps, rewards, trainingCaps) {
  const caps = [...planetCaps];
  for (const id of rewards) if (!caps.some((c) => c.id === id)) caps.push({ id, label: trainingCaps.find((c) => c[1] === id)?.[2] ?? id });
  return caps;
}
