// Песенник у папы: чистая логика экрана (поиск, порядок, подписи, слияние при сохранении).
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
