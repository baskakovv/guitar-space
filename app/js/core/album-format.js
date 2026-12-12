// Формат даты и длительности для альбома.
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
/** '2026-12-12' → '12 декабря' (пустая строка, если дата непонятна). */
export function dateRu(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return '';
  const mon = Number(m[2]) - 1;
  return mon >= 0 && mon < 12 ? `${Number(m[3])} ${MONTHS[mon]}` : '';
}
/** Секунды → 'м:сс'. */
export function durationText(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
