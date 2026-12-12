// Журнал нот, которые приложение сыграло через мастер-шину (по часам AudioContext).
// mic.js по нему отбрасывает «ноту», если её высота совпадает с нотой приложения, звучащей в этот момент
// с учётом задержки динамик → микрофон (второй слой защиты поверх AEC).

const CENTS = 40;

export function createPlaylog({ keepSec = 8 } = {}) {
  let notes = []; // {freq, t0, t1}
  let latest = -Infinity;

  function prune() {
    const edge = latest - keepSec;
    if (notes.length > 32 && notes[0].t1 < edge) notes = notes.filter((n) => n.t1 >= edge);
  }

  const log = {
    /** Нота freq (Гц) звучит с tStartSec (время контекста) durSec секунд. */
    note(freq, tStartSec, durSec) {
      if (!(freq > 0) || !Number.isFinite(freq) || !Number.isFinite(tStartSec)) return;
      const d = Number.isFinite(durSec) && durSec > 0 ? durSec : 0;
      notes.push({ freq, t0: tStartSec, t1: tStartSec + d });
      if (tStartSec > latest) latest = tStartSec;
      prune();
    },
    /** Ноты, которые в микрофоне слышны в момент tSec (время контекста), если путь до микрофона занимает delaySec. */
    activeAt(tSec, delaySec = 0, slackSec = 0) {
      const t = tSec - delaySec;
      const out = [];
      for (const n of notes) if (n.t0 - slackSec <= t && t <= n.t1 + slackSec) out.push({ freq: n.freq });
      return out;
    },
    /** Совпадает ли высота freq (±cents) с нотой приложения, слышной в момент tSec. */
    matches(freq, tSec, delaySec = 0, slackSec = 0, cents = CENTS) {
      if (!(freq > 0)) return false;
      const t = tSec - delaySec;
      for (const n of notes) {
        if (n.t0 - slackSec <= t && t <= n.t1 + slackSec && Math.abs(1200 * Math.log2(freq / n.freq)) <= cents) return true;
      }
      return false;
    },
    clear() { notes = []; latest = -Infinity; },
    get size() { return notes.length; },
  };
  return log;
}

/**
 * Правило «вместе»: мелодия, которую ведёт приложение, не звучит в регистре ребёнка (его диапазон ±1 полутон) —
 * такую ноту поднимаем на октаву (или две), чтобы она была выше. Остальные ноты не трогаем.
 */
export function leadMidi(midi, [lo, hi]) {
  if (midi < lo - 1 || midi > hi + 1) return midi;
  let m = midi;
  while (m <= hi + 1) m += 12;
  return m;
}
