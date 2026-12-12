// «Аккордий настраивает уши»: если фильтр эха ещё не сошёлся (первый запуск, новая комната), в начале урока один раз
// звучит «вжух» — короткий широкополосный звук, на котором фильтр учится за доли секунды. Сам шаг слушать не будет:
// пока звучит «вжух», микрофон не слушает ребёнка (фильтр учится).
// tuneEars(app, {say, wait}) → Promise<boolean> — true, если «вжух» прозвучал. Реплика — common.tuneEars (C-tuneEars).
const SAFE_GAIN = 0.5; // −6 дБ к обычному «вжуху»: в тихой комнате фильтру хватает, ребёнка не пугает
const TAIL_MS = 400; // хвост комнаты после «вжуха»

export function needsTuning(mic) {
  const st = mic?.aecState?.();
  return Boolean(st && st.active && !st.converged);
}

export async function tuneEars(app, { say = (l) => app?.akkordiy?.say?.(l), wait = (ms) => new Promise((r) => setTimeout(r, ms)), line = app?.content?.common?.tuneEars } = {}) {
  const mic = app?.mic, synth = app?.audio?.synth;
  if (!needsTuning(mic) || mic.isListening || !synth?.whoosh) return false;
  if (say && line) { try { await say(line); } catch { /* ignore */ } }
  if (!needsTuning(mic)) return false; // пока говорили, фильтр сошёлся на голосе
  const ctx = app.audio?.ctx;
  let dur = 1;
  try { dur = synth.whoosh(ctx?.currentTime ?? 0, { gain: SAFE_GAIN }) || 1; } catch { return false; }
  await wait(dur * 1000 + TAIL_MS);
  return true;
}
