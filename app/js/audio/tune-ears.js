// «Аккордий настраивает уши»: окно настройки фильтра эха. Аккордий просит не играть (common.tuneEars, C-tuneEars),
// звучит «вжух» — короткий широкополосный звук, на котором фильтр учится за доли секунды. Всё это время держим
// mic.tuning(true): фильтр учится, даже если уже сошёлся (ребёнок молчит — учить безопасно). Вне таких окон сошедшийся
// фильтр заморожен (mic.js): между шагами ребёнок с гитарой в руках играет, и обучение на гитаре портит фильтр.
// Плеер урока зовёт перед первым шагом с микрофоном (force) и перед следующими, пока фильтр не сошёлся (не больше
// TUNE_MAX раз за урок).
// tuneEars(app, {say, force, alive, until, wait}) → Promise<'tuned' | 'skip' | 'cancelled'>:
//   say(line) → Promise (договорил); alive() — шаг ещё жив; until — промис отмены («Назад», выход): ждать бросаем сразу.
const SAFE_GAIN = 0.5; // −6 дБ к обычному «вжуху»: в тихой комнате фильтру хватает, ребёнка не пугает
const TAIL_MS = 400; // хвост комнаты после «вжуха»
const QUIET_MAX_MS = 8000; // дольше прежнюю реплику не ждём
export const TUNE_MAX = 2; // попыток за урок

/** Фильтр эха работает, но ещё не сошёлся. */
export function needsTuning(mic) {
  const st = mic?.aecState?.();
  return Boolean(st && st.active && !st.converged);
}

/** Есть ли что настраивать: микрофон идёт через AEC (не наушники, не выключен). */
const aecActive = (mic) => Boolean(mic?.aecState?.()?.active);

export async function tuneEars(app, {
  say = (l) => app?.akkordiy?.say?.(l),
  force = false,
  alive = () => true,
  until = null,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  line = app?.content?.common?.tuneEars,
} = {}) {
  const mic = app?.mic, synth = app?.audio?.synth;
  if (!aecActive(mic) || mic.isListening || !synth?.whoosh) return 'skip';
  if (!force && !needsTuning(mic)) return 'skip';
  let stopped = false;
  const stop = until ? until.then(() => { stopped = true; }) : null;
  const gone = () => stopped || !alive();
  const pause = (ms) => (stop ? Promise.race([wait(ms), stop]) : wait(ms));
  // прежняя реплика (похвала, итог шага) договаривается, а не обрывается
  for (let t = 0; t < QUIET_MAX_MS && app?.akkordiy?.talking; t += 100) {
    await pause(100);
    if (gone()) return 'cancelled';
  }
  if (gone()) return 'cancelled';
  mic.tuning?.(true);
  try {
    if (say && line) {
      try { await (stop ? Promise.race([say(line), stop]) : say(line)); } catch { /* ignore */ }
    }
    if (gone()) return 'cancelled';
    if (!aecActive(mic) || mic.isListening) return 'skip';
    const ctx = app.audio?.ctx;
    let dur = 1;
    try { dur = synth.whoosh(ctx?.currentTime ?? 0, { gain: SAFE_GAIN }) || 1; } catch { return 'skip'; }
    await pause(dur * 1000 + TAIL_MS);
    return gone() ? 'cancelled' : 'tuned';
  } finally {
    mic.tuning?.(false);
  }
}
