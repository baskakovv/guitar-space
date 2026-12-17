// Аккорды и стиль сопровождения: разбор названий. Общее для проверки песни (song.js) и партий музыкантов (band.js).
export const STYLES = ['march', 'waltz', 'lullaby', 'dance'];
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** «Am» → [9, 0, 4], «G7» → [7, 11, 2, 5]: номера звуков 0–11, первый — основной тон. */
export function chordTones(name) {
  const m = /^([A-G])([#b]?)(m?)(7?)$/.exec(name);
  if (!m) throw new Error(`Неизвестный аккорд «${name}»`);
  const root = PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return [0, m[3] ? 3 : 4, 7, ...(m[4] ? [10] : [])].map((x) => (root + x + 12) % 12);
}

/** Стиль песни: заданный в поле band или по размеру. */
export const bandStyle = (song) => song.band?.style ?? (song.meter[0] === 3 ? 'waltz' : 'march');

/** Проверка полей band и chords при загрузке песни: ошибка — исключение. */
export function checkHarmony(song) {
  const st = song.band?.style, three = song.meter[0] === 3;
  if (song.band !== undefined && (!STYLES.includes(st) || (st === 'waltz' && !three) || (['march', 'dance'].includes(st) && three))) throw new Error(`Песня ${song.id}: неверный стиль «${st}» для размера ${song.meter.join('/')}`);
  for (const c of song.chords ?? []) if (c !== null) for (const name of String(c).split(/\s+/).filter(Boolean)) chordTones(name);
}
