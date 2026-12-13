// Песенник: урок «по кусочкам» для песни от папы и выбор уровня по знакомым нотам.

/** 🟡, если все ноты мелодии (уровень yellow) Фёдор уже знает; иначе 🟢 (ритм на открытых струнах). */
export function piecesLevel(song, known) {
  const sfs = song.bars.yellow.flat().filter((n) => !n.rest).flatMap((n) => (Array.isArray(n.sf) ? n.sf : [n.sf]));
  return sfs.every((sf) => known.has(sf)) ? 'yellow' : 'green';
}

/**
 * Урок: название → «Смотри» → кусочки по два такта в «🐾 Жду» → целиком «Вместе» → выступление (с записью).
 * → { lessonId, inline: {id, steps}, back: 'songs' }
 */
export function buildPiecesLesson(song, level, common) {
  const L = common.songbook;
  const id = `B-${song.id.slice(7)}`;
  const base = { type: 'song', block: 'song', song: song.id, songData: song, level, repeats: 1 };
  const n = song.form?.length ?? song.bars[level].length;
  const pieces = [];
  for (let i = 0; i < n; i += 2) pieces.push({ ...base, prompt: L.piece, bars: [i, Math.min(i + 1, n - 1)], practice: 'wait' });
  const steps = [
    { type: 'say', block: 'ritual', ...L.intro, pose: 'wave', show: { kind: 'title', text: song.title } },
    { ...base, prompt: L.watch, listenOnly: true },
    ...pieces,
    { ...base, prompt: L.together },
    { ...base, prompt: L.perform, perform: true },
  ];
  return { lessonId: id, inline: { id, steps }, back: 'songs' };
}
