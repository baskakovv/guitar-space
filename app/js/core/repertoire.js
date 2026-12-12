// «Мои песни»: какие песни известны Фёдору и какие уровни открыты. Чистая логика, без DOM.
import { starsForAccuracy } from './judge.js';

export const LEVELS = ['green', 'yellow', 'red'];

/** Шаги `song` урока → [{song, level, finger?, listenOnly}]. */
export function songStepsOf(lesson) {
  return (lesson?.steps ?? []).filter(s => s.type === 'song' && s.song).map(s => ({ song: s.song, level: s.level ?? 'green', finger: s.finger, listenOnly: Boolean(s.listenOnly) }));
}

/**
 * buildRepertoire({lessons:{id: урок}, order:[id…], state}) →
 *  {cards:[{id, known, firstLesson, levels:[{level, open, accuracy, tempo, stars}], finger:{level: карта}}], nextLesson}
 * Песня известна по пройденному уроку с её шагом `song` (иначе — силуэт «?»); уровень открыт, если был в таком уроке
 * (при unlockAll открыто всё). Уровень, что встретился только в listenOnly-шаге, открыт для «Послушать» (open), но не для «Играть» (playable). Звёзды берутся из точности (starsForAccuracy), а не из записанного поля.
 * nextLesson — ближайший непройденный урок со song-шагом (для пустого состояния).
 */
export function buildRepertoire({ lessons, order, state }) {
  const done = state.done ?? {};
  const all = Boolean(state.settings?.unlockAll);
  const byId = new Map();
  let nextLesson = null;
  for (const lid of order) {
    const steps = songStepsOf(lessons[lid]);
    if (!steps.length) continue;
    const met = Boolean(done[lid]);
    if (!met && !nextLesson) nextLesson = lid;
    for (const st of steps) {
      let c = byId.get(st.song);
      if (!c) { c = { id: st.song, known: false, firstLesson: lid, open: new Set(), play: new Set(), finger: {} }; byId.set(st.song, c); }
      if (met) { c.known = true; c.open.add(st.level); if (!st.listenOnly) c.play.add(st.level); if (st.finger && !c.finger[st.level]) c.finger[st.level] = st.finger; }
    }
  }
  const cards = [...byId.values()].map(c => ({
    id: c.id, known: c.known || all, firstLesson: c.firstLesson, finger: c.finger,
    levels: LEVELS.map(level => {
      const rec = state.songs?.[c.id]?.[level];
      const acc = typeof rec?.accuracy === 'number' ? rec.accuracy : null;
      return { level, open: all || c.open.has(level), playable: all || c.play.has(level), accuracy: acc, tempo: acc === null ? null : rec.tempo ?? null, stars: acc === null ? 0 : starsForAccuracy(acc) };
    }),
  }));
  return { cards, nextLesson };
}
