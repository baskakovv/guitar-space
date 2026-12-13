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

const plural = (n, one, few, many) => { const m = n % 100, d = n % 10; return m >= 11 && m <= 14 ? many : d === 1 ? one : d >= 2 && d <= 4 ? few : many; };
/** Длительность словами для экрана: 75 → '1 минута 15 секунд'. */
export function durationWords(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0)), m = Math.floor(s / 60), r = s % 60;
  const parts = [];
  if (m) parts.push(`${m} ${plural(m, 'минута', 'минуты', 'минут')}`);
  if (r || !m) parts.push(`${r} ${plural(r, 'секунда', 'секунды', 'секунд')}`);
  return parts.join(' ');
}
/** 'K3' → 'урок К.3', 'Z10' → 'урок З.10' (буквы русские, как в самом приложении); непонятное → пусто. */
export function lessonLabel(id) {
  const m = /^([KZ])(\d+)$/.exec(String(id ?? ''));
  return m ? `урок ${m[1] === 'K' ? 'К' : 'З'}.${m[2]}` : '';
}
/** Подпись выступления в альбоме: {kind:'perf', stars:2} → '⭐⭐ выступление'; остальные записи → пусто. */
export function perfLabel(t) {
  return t?.kind === 'perf' ? `${'⭐'.repeat(Math.max(0, Math.min(3, Number(t.stars) || 0)))} выступление` : '';
}
