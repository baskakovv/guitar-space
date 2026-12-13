// Песенник: чистая логика экранов (поиск, порядок, подписи, слияние при сохранении, полка Фёдора).
import { starsForAccuracy } from '../core/judge.js';

const LEVELS = ['green', 'yellow', 'red'];
const norm = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е').trim();

/** Строки библиотеки по названию: без регистра, «ё» = «е». Пустой запрос — все. */
export function filterRows(rows, query) {
  const q = norm(query);
  return q ? rows.filter((r) => norm(r.title).includes(q)) : rows;
}
/** Новые сверху (по дате), копия массива. */
export const sortRows = (rows) => [...rows].sort((a, b) => String(b.dateISO ?? '').localeCompare(String(a.dateISO ?? '')));

/** Название песни при импорте: из файла, иначе имя файла без расширения. */
export function importTitle({ title, fileName }) {
  const t = String(title ?? '').trim();
  if (t) return t;
  return String(fileName ?? '').replace(/\.[^.]+$/, '').trim() || 'Песня';
}
/** [from, to] позиции с нуля → «такты 1–16» / «такт 5». */
export const rangeLabel = ([from, to]) => (from === to ? `такт ${from + 1}` : `такты ${from + 1}–${to + 1}`);

/**
 * Запись к сохранению: новая песня, а от прежней (та же песня или правка старой) — полка, дата и «уже видел».
 * shelf: true — ещё и поставить на полку.
 */
export function mergeSaved(song, old, { shelf = false } = {}) {
  const out = old ? { ...song, dateISO: old.dateISO ?? song.dateISO, onShelf: Boolean(old.onShelf), isNew: Boolean(old.isNew) } : { ...song };
  if (shelf) out.onShelf = true;
  return out;
}

/** Полка «🎈 Песни от папы»: только onShelf, новые сверху; звёзды уровней — из точности в прогрессе. */
export function shelfCards(rows, state) {
  return sortRows(rows.filter((r) => r.onShelf)).map((r) => ({
    id: r.id, title: r.title, isNew: Boolean(r.isNew),
    levels: LEVELS.map((level) => {
      const acc = state.songs?.[r.id]?.[level]?.accuracy;
      return { level, stars: typeof acc === 'number' ? starsForAccuracy(acc) : 0 };
    }),
  }));
}

/**
 * Что делать с входящими: 'bad' — не похоже на файл песни; 'crashed' — разбор этого файла в прошлый раз не завершился
 * (вкладка упала), снова сам не разбираем; 'parse' — разобрать. wasTried(key) — была ли незавершённая попытка.
 */
export const inboxActions = (items, wasTried) => items.map((it) => ({ ...it, action: !it.ok ? 'bad' : wasTried(it.key) ? 'crashed' : 'parse' }));

/** Название песни для Фёдора: правка папы; иначе название файла (или имя файла), а кусок ровно по части сборника — «Название — часть». */
export function songTitle({ title, fileName, secs = [], range = null, custom = '' }) {
  const own = String(custom ?? '').trim();
  if (own) return own;
  const base = importTitle({ title, fileName });
  const sec = range && secs.length > 1 ? secs.find((s) => s.from === range[0] && s.to === range[1]) : null;
  return sec && sec.name !== base ? `${base} — ${sec.name}` : base;
}

/** Сдвинуть границу куска which ('from'|'to') на d в пределах [0, n−1], не переходя другую. Без куска — вся песня. */
export function nudgeRange(range, n, which, d) {
  const [from, to] = range ?? [0, n - 1];
  if (which === 'from') return [Math.min(to, Math.max(0, from + d)), to];
  return [from, Math.max(from, Math.min(n - 1, to + d))];
}
